import type { DeckTier, dogSafeSchema } from "../../dtos/dog-dto";
import type { DeckShortReason } from "./short-reason";
import type { Dog } from "@prisma/client";
import type { Sql } from "@prisma/client/runtime/library";
import type { z } from "zod";

import prisma from "@pegada/database";
import { ANALYTICS_EVENTS } from "@pegada/shared/analytics/events";
import { DECK_RADIUS_STEPS_KM } from "@pegada/shared/constants/constants";
import { IMAGE_STATUS } from "@pegada/shared/schemas/dog-schema";
import { Gender, PlanType, Prisma, SwipeType } from "@prisma/client";

import { captureEvent } from "../../shared/analytics";
import { getShortReason } from "./short-reason";

type DogSafeSchema = z.infer<typeof dogSafeSchema>;

/** A row as it comes back from the deck query, tagged with the tier it came from. */
type DeckDog = DogSafeSchema & { deckTier: DeckTier };

/**
 * How long a pass keeps a dog out of the deck.
 *
 * It used to be thirty days, applied inline in the primary query, which meant a
 * pass was the only signal strong enough to empty a deck for a month. Fourteen
 * days is short enough that a small city refills, and the recycled dogs are now
 * held back to the last tier so they can never displace a dog nobody has seen.
 */
const PASS_COOLDOWN_DAYS = 14;

const DAY_IN_MS = 24 * 60 * 60 * 1000;

/** The radii the supply probe counts, in kilometers. */
const SUPPLY_RADII_KM = [10, 25, 50] as const;

type SupplyCounts = {
  supply10km: number | null;
  supply25km: number | null;
  supply50km: number | null;
  /** Within 25 km, opposite gender, not swiped yet. Attribute prefs ignored. */
  unswiped25km: number | null;
  /** The same, with the attribute prefs applied. */
  matching25km: number | null;
};

const UNKNOWN_SUPPLY: SupplyCounts = {
  supply10km: null,
  supply25km: null,
  supply50km: null,
  unswiped25km: null,
  matching25km: null,
};

/** The slider ends here, so a preference at or past it filters nothing. */
const RADIUS_SLIDER_END_KM = 295;

/**
 * What `radius_step_km` reports for the last step, the one with no radius. It
 * is half the circumference of the earth, so it reads as "everywhere" in a
 * chart without needing a second column for a number that has no bound.
 */
const ANYWHERE_STEP_KM = 20_000;

/**
 * Kilometers in a degree of latitude, rounded down on purpose. The bounding box
 * is only allowed to be too big: a box a hair too small would drop a dog that
 * sits right on the edge of the radius, and the exact distance test that
 * follows it would never get the chance to keep it.
 */
const KM_PER_DEGREE_LATITUDE = 110.5;

/** Above this latitude a degree of longitude is too short to bound a box. */
const POLAR_LATITUDE = 89;

/**
 * What the app needs to describe the deck honestly, next to the dogs.
 *
 * Every number in it is measured, never estimated or padded. `supply` and
 * `city` are only looked up when the deck came back short or had to widen,
 * which is also the only time anyone reads them, so a full deck inside the
 * person's own radius pays nothing for this.
 */
export type DeckMeta = {
  /** The radius that was applied, or null when the person set none. */
  preferredRadiusKm: number | null;
  /** The distance of the farthest dog on this page, null if none had one. */
  farthestServedKm: number | null;
  reason: DeckShortReason | null;
  /**
   * True when the deck reached the last, unbounded step, so no radius is left
   * to widen to. A button offering one would not bring a single dog back.
   */
  reachedAnywhere: boolean;
  /** Dogs near the person before any preference, null when not measured. */
  supply: { within10km: number; within25km: number; within50km: number } | null;
  city: string | null;
};

type Deck = { items: DogSafeSchema[]; meta: DeckMeta };

/** Where the person asking is. A missing coordinate means they are not placed. */
export type DeckViewer = {
  city: string | null;
  latitude: number | null;
  longitude: number | null;
};

type PlacedViewer = { latitude: number; longitude: number };

const isPlaced = (viewer: DeckViewer): viewer is DeckViewer & PlacedViewer =>
  viewer.latitude !== null && viewer.longitude !== null;

type Plan = {
  preferences: Sql;
  swipeHistory: Sql;
  tier: DeckTier;
  /** The exact circle. `preferences` only carries the box around it. */
  radius?: { km: number; viewer: PlacedViewer };
  /**
   * Set on the steps that widen the radius, with the radius they reach. The
   * last step has no radius at all and carries `ANYWHERE_STEP_KM`.
   */
  step?: { km: number };
  /**
   * Orders the page by the radius rung each dog falls in before anything else,
   * so a single query boxed at the widest rung still serves near dogs first.
   */
  rungs?: readonly number[];
};

/**
 * The radii the deck widens through after the person's own: 25, 50, 100 and
 * 300 km, minus any the person's own radius already covers.
 */
export const getRadiusSteps = (preferredKm: number) =>
  [
    ...new Set([
      Math.max(preferredKm, DECK_RADIUS_STEPS_KM[0]),
      ...DECK_RADIUS_STEPS_KM,
    ]),
  ]
    .filter((km) => km > preferredKm)
    .sort((a, b) => a - b);

export { getShortReason };
export type { DeckShortReason };

export class SuggestionService {
  static #clusterizeByDistance(bucketRanges: number[]) {
    const caseExpression = [Prisma.sql`CASE `];

    // Handle null values
    caseExpression.push(
      Prisma.sql`WHEN "subquery"."distance" IS NULL THEN ${bucketRanges.length + 1} `,
    );

    // Handle the rest of the ranges
    for (const [index, range] of bucketRanges.entries()) {
      caseExpression.push(
        Prisma.sql`WHEN "subquery"."distance" < ${range} THEN ${index} `,
      );
    }

    // Handle values greater than the last range
    caseExpression.push(Prisma.sql`ELSE ${bucketRanges.length} END`);

    return Prisma.join(caseExpression, "");
  }

  // Store the clusterizeByDistance result
  static #clusterizedDistancesSql = SuggestionService.#clusterizeByDistance(
    // Bucket ranges in kilometers
    [10, 20, 30, 40, 50, 75, 100, 250, 500, 1000, 2500, 5000, 10000],
  );

  /** The one condition the fallback tiers are allowed to drop. */
  static #buildGenderCondition(dog: Dog) {
    return Prisma.sql`"Dog"."gender" = ${dog.gender === Gender.MALE ? Gender.FEMALE : Gender.MALE}::"Gender"`;
  }

  /**
   * The preferences that describe the dog rather than where it is.
   *
   * A missing value on the other dog always passes: a profile with no size set
   * is unknown, not a mismatch, and dropping it would shrink the deck for a
   * reason the person who set the preference never asked for.
   */
  static #buildAttributeConditions(dog: Dog) {
    const conditions: Sql[] = [];

    if (dog.preferredColor) {
      /* If the dog has the preferred color or no color, include it in the results */
      conditions.push(
        Prisma.sql`("Dog"."color" = ${dog.preferredColor}::"Color" OR "Dog"."color" IS NULL)`,
      );
    }

    if (dog.preferredSize) {
      /* If the dog has the preferred size or no size, include it in the results */
      conditions.push(
        Prisma.sql`("Dog"."size" = ${dog.preferredSize}::"Size" OR "Dog"."size" IS NULL)`,
      );
    }

    if (dog.preferredMinAge || dog.preferredMaxAge) {
      const minAge = dog.preferredMinAge ?? 0;
      const maxAge = dog.preferredMaxAge ?? 100; // 100 years old is too old for a human, let alone a dog

      /* If the dog is within the preferred age range or has no birth date, include it in the results */
      conditions.push(
        Prisma.sql`(EXTRACT(YEAR FROM AGE(NOW(), "Dog"."birthDate")) BETWEEN ${minAge} AND ${maxAge} OR "Dog"."birthDate" IS NULL)`,
      );
    }

    if (dog.preferredBreedId) {
      /* If the dog is within the preferred breed or no breed, include it in the results */
      conditions.push(
        Prisma.sql`("Dog"."breedId" = ${dog.preferredBreedId} OR "Dog"."breedId" IS NULL)`,
      );
    }

    return conditions;
  }

  /**
   * The radius the person set, or null when they never set one.
   *
   * 295 km and up is treated as "anywhere" because that is where the slider
   * ends, so a query for it would only cost time.
   */
  static #getPreferredRadiusKm(dog: Dog) {
    if (
      !dog.preferredMaxDistance ||
      dog.preferredMaxDistance >= RADIUS_SLIDER_END_KM
    ) {
      return null;
    }

    return dog.preferredMaxDistance;
  }

  /**
   * A latitude and longitude box around the viewer, written as plain ranges on
   * `User.latitude` and `User.longitude` so the btree indexes on them can
   * narrow the scan before the exact distance is ever computed. A box built
   * from the viewer's row inside the query is a join filter, which the planner
   * can only apply after reading every user; the bounds are numbers here so it
   * can use them as index conditions.
   *
   * It is a strict superset of the circle, so it never drops a dog the
   * distance test would have kept. The longitude span is taken at the latitude
   * farthest from the equator inside the box, where a degree is shortest, and a
   * box that reaches a pole keeps every longitude. A box that crosses the
   * antimeridian is two ranges instead of one.
   */
  static #buildBoundingBox(radiusKm: number, viewer: PlacedViewer) {
    const dLat = radiusKm / KM_PER_DEGREE_LATITUDE;
    const latitude = Prisma.sql`"User"."latitude" BETWEEN ${viewer.latitude - dLat}::float8 AND ${viewer.latitude + dLat}::float8`;

    const widestLatitude = Math.abs(viewer.latitude) + dLat;
    if (widestLatitude >= POLAR_LATITUDE) return latitude;

    const dLng = dLat / Math.cos((widestLatitude * Math.PI) / 180);
    const west = viewer.longitude - dLng;
    const east = viewer.longitude + dLng;

    if (west < -180) {
      return Prisma.sql`${latitude} AND ("User"."longitude" >= ${west + 360}::float8 OR "User"."longitude" <= ${east}::float8)`;
    }

    if (east > 180) {
      return Prisma.sql`${latitude} AND ("User"."longitude" >= ${west}::float8 OR "User"."longitude" <= ${east - 360}::float8)`;
    }

    return Prisma.sql`${latitude} AND "User"."longitude" BETWEEN ${west}::float8 AND ${east}::float8`;
  }

  /**
   * The box, as a tier's condition. `OR false` never changes which dogs match.
   *
   * After five runs of a prepared statement Postgres may settle on one plan
   * made without the values. Blind, it guesses a box holds one user and looks
   * up every dog in a city one at a time. A flag it cannot see is false makes
   * that plan cost half the table, so it keeps planning for the real box, where
   * the flag folds away. The bounds could be written into the SQL instead, but
   * then every person is a new statement and pays a second round trip for it.
   * The warm connection test fails without this.
   */
  static #buildRadiusCondition(radiusKm: number, viewer: PlacedViewer) {
    return Prisma.sql`(${SuggestionService.#buildBoundingBox(radiusKm, viewer)} OR ${false}::boolean)`;
  }

  /** Glues a tier's conditions onto the shared WHERE clause. */
  static #joinConditions(conditions: Sql[]) {
    if (conditions.length === 0) return Prisma.empty;
    return Prisma.join(conditions, " AND ", " AND ");
  }

  /**
   * Dogs this one has already judged, excluded outright.
   *
   * Used by every tier except the recycled one, so an old pass can only ever
   * come back at the very end of a page and never twice.
   */
  static #buildNeverSwipedExpression(dog: Dog) {
    return Prisma.sql`NOT EXISTS (
      SELECT 1 FROM "Interest"
      WHERE "requesterId" = ${dog.id}
      AND "responderId" = "Dog"."id"
      AND "swipeType" IN (
        ${SwipeType.NOT_INTERESTED}::"SwipeType",
        ${SwipeType.INTERESTED}::"SwipeType",
        ${SwipeType.MAYBE}::"SwipeType"
      )
    )`;
  }

  static #buildUnswipedCondition(dog: Dog) {
    return Prisma.sql`AND ${SuggestionService.#buildNeverSwipedExpression(dog)}`;
  }

  /** The mirror image: only dogs passed on long enough ago to be worth another look. */
  static #buildRecycledPassCondition(dog: Dog, passedBefore: Date) {
    return Prisma.sql`AND EXISTS (
      SELECT 1 FROM "Interest"
      WHERE "requesterId" = ${dog.id}
      AND "responderId" = "Dog"."id"
      AND "swipeType" = ${SwipeType.NOT_INTERESTED}::"SwipeType"
      AND "updatedAt" <= ${passedBefore}
    )
    AND NOT EXISTS (
      SELECT 1 FROM "Interest"
      WHERE "requesterId" = ${dog.id}
      AND "responderId" = "Dog"."id"
      AND "swipeType" IN (
        ${SwipeType.INTERESTED}::"SwipeType",
        ${SwipeType.MAYBE}::"SwipeType"
      )
    )`;
  }

  // Make distances less accurate for security reasons. Up to 1 decimal place is enough.
  static #anonimizeDistances(dogs: DeckDog[]) {
    return dogs.map((dog) => ({
      ...dog,
      distance: dog.distance ? Math.round(dog.distance * 10) / 10 : null,
    }));
  }

  /**
   * One page of one tier.
   *
   * Everything outside `preferences` and `swipeHistory` is a hard exclusion and
   * is identical in every tier: the viewer's own dog, deleted and banned dogs,
   * the photo gate, and the ids the client already holds.
   *
   * The dogs are put in order using only what sits on `Dog` and `User`, and the
   * photo gate, which costs index lookups for every dog it looks at, runs down
   * that order until the page is full. Checking every candidate before sorting
   * made a page of ten cost as much as the whole city. `OFFSET 0` keeps the
   * planner from merging the steps back together; without it the page would be
   * slower, never different.
   *
   * A dog with no location is outside every radius: counting it in made every
   * radius a lie and filled decks with dogs nobody could place. It can still
   * turn up in the last, unbounded step.
   */
  static #queryTier({
    dog,
    excludeIds,
    limit,
    preferences,
    radius,
    rungs,
    swipeHistory,
  }: {
    dog: Dog;
    excludeIds: string[];
    limit: number;
    preferences: Sql;
    radius?: Plan["radius"];
    rungs?: readonly number[];
    swipeHistory: Sql;
  }) {
    // The nearest rung first, whatever the rest of the order says. The last
    // rung is everything past the one before it, so a single rung has nothing to
    // order, and `Prisma.join` throws on the empty list it would leave.
    const rungOrder =
      rungs && rungs.length > 1
        ? Prisma.sql`CASE ${Prisma.join(
            rungs
              .slice(0, -1)
              .map(
                (rungKm, index) =>
                  Prisma.sql`WHEN "subquery"."distance" <= ${rungKm} THEN ${index}`,
              ),
            " ",
          )} ELSE ${rungs.length - 1} END ASC, `
        : Prisma.empty;

    const notInCondition =
      excludeIds.length > 0
        ? Prisma.sql`AND "Dog"."id" NOT IN (${Prisma.join(excludeIds)})`
        : Prisma.empty;

    // The exact test sits outside the scan the box narrows. Next to the box it
    // made the planner expect a handful of dogs and look every one up alone.
    const radiusCondition = radius
      ? Prisma.sql`WHERE ST_DistanceSphere(
            ST_MakePoint("subquery"."longitude", "subquery"."latitude"),
            ST_MakePoint(${radius.viewer.longitude}::float8, ${radius.viewer.latitude}::float8)
          ) / 1000 <= ${radius.km}::float8`
      : Prisma.empty;

    return prisma.$queryRaw<DogSafeSchema[]>`
    /* Everything the app shows, read only for the dogs on the page */
    SELECT
      "Dog"."id",
      "Dog"."bio",
      "Dog"."birthDate",
      "Dog"."color",
      "Dog"."gender",
      "Dog"."name",
      "Dog"."pedigreeProof",
      "Dog"."size",
      "Dog"."weight",
      "Dog"."hasPedigree",
      /* Build the breed id and slug */
      CASE
        WHEN "Breed"."id" IS NULL THEN NULL ELSE
        json_build_object('id', "Breed"."id", 'slug', "Breed"."slug")
        END AS "breed",
      /* Create a JSON array of the images */
      COALESCE(
        (
          SELECT json_agg(
            json_build_object(
              'id', "Image"."id",
              'url', "Image"."url",
              'position', "Image"."position",
              'blurhash', "Image"."blurhash"
            )
            ORDER BY "Image"."position" ASC
          )
          FROM "Image"
          WHERE "Dog"."id" = "Image"."dogId"
          AND "Image"."status" = ${IMAGE_STATUS.APPROVED}::"ImageStatus"
        ),
        '[]'
      ) AS "images",
      "page"."distance",
      /* Create a JSON object for the dogs user */
      json_build_object('plan', "page"."plan") AS "user"
    FROM (
      /* Walk the dogs in order and stop at the limit */
      SELECT "ranked"."id", "ranked"."distance", "ranked"."plan", "ranked"."place"
      FROM (
        /* Radius rung when widening, then priority, then how close, then who
           was here most recently. The id only settles exact ties, which used
           to come out in whatever order the plan produced. */
        SELECT
          "subquery"."id",
          "subquery"."distance",
          "subquery"."plan",
          ROW_NUMBER() OVER (
            ORDER BY ${rungOrder}priority DESC, ${SuggestionService.#clusterizedDistancesSql} ASC, "lastActiveAt" DESC NULLS LAST, "subquery"."id" ASC
          ) AS "place"
        FROM (
          SELECT
            "Dog"."id",
            "User"."lastActiveAt" AS "lastActiveAt",
            "User"."latitude",
            "User"."longitude",
            "User"."plan",
            /* Calculate the distance between the user and the dog */
            CASE
              WHEN "User"."latitude" IS NULL OR "User"."longitude" IS NULL OR "MainUser"."latitude" IS NULL OR "MainUser"."longitude" IS NULL THEN NULL
              ELSE ST_DistanceSphere(ST_MakePoint("User"."longitude", "User"."latitude"), ST_MakePoint("MainUser"."longitude", "MainUser"."latitude")) / 1000
              END AS distance,
            /* Premium buys priority over the people who liked YOU: the
               "responderId" filter is what scopes it to this deck. Without it the
               subquery selected every requester in the table, so one premium dog
               who had liked anyone at all sorted to the top of everyone's stack. */
            CASE
              WHEN "User"."plan" = ${PlanType.PREMIUM}::"PlanType" AND "Dog"."id" IN (
                SELECT "requesterId" FROM "Interest"
                WHERE "responderId" = ${dog.id}
                AND "swipeType" IN (${SwipeType.INTERESTED}::"SwipeType", ${SwipeType.MAYBE}::"SwipeType")
                AND "deletedAt" IS NULL
              ) THEN 1
              ELSE 0
              END as priority
          /* Join the Dog table with the User table */
          FROM "Dog"
          JOIN "User" ON "Dog"."userId" = "User"."id"
          /* Join the User table with the MainUser table */
          JOIN "User" AS "MainUser" ON "MainUser"."id" = ${dog.userId}
          WHERE TRUE
          /* Exclude dogs already loaded on the client or already served on this page. */
          ${notInCondition}
          /* Never return the viewer's own dog. */
          AND "Dog"."id" <> ${dog.id}
          /* Exclude dogs that have been deleted */
          AND "Dog"."deletedAt" IS NULL
          AND "Dog"."banned" = false
          AND "User"."deletedAt" IS NULL
          /* What this tier does about dogs already swiped on */
          ${swipeHistory}
          /* Add additional conditions based on the preferences of the dog and user */
          ${preferences}
          OFFSET 0
        ) AS subquery
        ${radiusCondition}
        ORDER BY "place" ASC
        OFFSET 0
      ) AS "ranked"
      /* Exclude dogs with any rejected images and no approved images. Shadowban.
         No image at all is NULL here, which excludes the dog too. */
      WHERE (
        SELECT
          BOOL_OR("Image"."status" = ${IMAGE_STATUS.APPROVED}::"ImageStatus")
          AND NOT BOOL_OR("Image"."status" = ${IMAGE_STATUS.REJECTED}::"ImageStatus")
        FROM "Image"
        WHERE "Image"."dogId" = "ranked"."id"
      )
      ORDER BY "ranked"."place" ASC
      /* Limit the number of results to the specified limit */
      LIMIT ${limit}
    ) AS "page"
    JOIN "Dog" ON "Dog"."id" = "page"."id"
    LEFT JOIN "Breed" ON "Breed"."id" = "Dog"."breedId"
    ORDER BY "page"."place" ASC
  `;
  }

  /**
   * How many dogs exist near this one at all, before any preference is applied.
   *
   * This is the denominator the deck never had. A short deck can mean the
   * filters are too tight or it can mean the city is empty, and the two need
   * completely different fixes.
   *
   * It is only asked on a short deck. The counts scan every dog and every
   * image, which is around 175 ms on a table this size, and a full page has
   * already answered the only question they exist to settle. The widest radius
   * it counts is boxed first, so the scan only touches dogs that could be in
   * it.
   *
   * Best effort: a probe that fails is a deck without numbers, not a failed
   * deck.
   */
  static async #getSupplyCounts(
    dog: Dog,
    viewer: DeckViewer,
  ): Promise<SupplyCounts> {
    // Nothing to measure from, so nothing to count.
    if (!isPlaced(viewer)) return UNKNOWN_SUPPLY;

    const [near, mid, far] = SUPPLY_RADII_KM;
    const attributeConditions =
      SuggestionService.#buildAttributeConditions(dog);
    const matchesAttributes =
      attributeConditions.length === 0
        ? Prisma.sql`TRUE`
        : Prisma.join(attributeConditions, " AND ");

    try {
      const [row] = await prisma.$queryRaw<
        {
          matching25: number;
          unswiped25: number;
          within10: number;
          within25: number;
          within50: number;
        }[]
      >`
      WITH "eligible" AS (
        SELECT
          ST_DistanceSphere(
            ST_MakePoint("User"."longitude", "User"."latitude"),
            ST_MakePoint(${viewer.longitude}::float8, ${viewer.latitude}::float8)
          ) / 1000 AS "distance",
          /* What the viewer would actually be shown: not judged yet, and the
             gender they are looking for. Attribute preferences are kept apart
             so the two can be told from each other. */
          (
            ${SuggestionService.#buildGenderCondition(dog)}
            AND ${SuggestionService.#buildNeverSwipedExpression(dog)}
          ) AS "candidate",
          (${matchesAttributes}) AS "matchesAttributes"
        FROM "Dog"
        JOIN "User" ON "Dog"."userId" = "User"."id"
        WHERE "Dog"."id" <> ${dog.id}
        AND "Dog"."deletedAt" IS NULL
        AND "Dog"."banned" = false
        AND "User"."deletedAt" IS NULL
        AND "User"."latitude" IS NOT NULL
        AND "User"."longitude" IS NOT NULL
        AND ${SuggestionService.#buildBoundingBox(far, viewer)}
        AND EXISTS (
          SELECT 1 FROM "Image"
          WHERE "Image"."dogId" = "Dog"."id"
          AND "Image"."status" = ${IMAGE_STATUS.APPROVED}::"ImageStatus"
        )
        AND NOT EXISTS (
          SELECT 1 FROM "Image"
          WHERE "Image"."dogId" = "Dog"."id"
          AND "Image"."status" = ${IMAGE_STATUS.REJECTED}::"ImageStatus"
        )
      )
      SELECT
        COUNT(*) FILTER (WHERE "distance" <= ${near})::int AS "within10",
        COUNT(*) FILTER (WHERE "distance" <= ${mid})::int AS "within25",
        COUNT(*) FILTER (WHERE "distance" <= ${far})::int AS "within50",
        COUNT(*) FILTER (WHERE "distance" <= ${mid} AND "candidate")::int AS "unswiped25",
        COUNT(*) FILTER (WHERE "distance" <= ${mid} AND "candidate" AND "matchesAttributes")::int AS "matching25"
      FROM "eligible"
    `;

      if (!row) return UNKNOWN_SUPPLY;

      return {
        supply10km: row.within10,
        supply25km: row.within25,
        supply50km: row.within50,
        unswiped25km: row.unswiped25,
        matching25km: row.matching25,
      };
    } catch {
      return UNKNOWN_SUPPLY;
    }
  }

  /** Counts a page by tier without walking the list four times. */
  static #countByTier(deck: DeckDog[], tier: DeckTier) {
    return deck.filter((entry) => entry.deckTier === tier).length;
  }

  /**
   * The event is best effort. A deck that was already built is not worth
   * failing over a number nobody is waiting on.
   *
   * It goes out on every page. The supply behind it does not: it was only
   * measured when the page came back short, which is the only case where the
   * answer changes what anyone would do about it.
   */
  static #reportDeckServed({
    dog,
    deck,
    radiusKm,
    requested,
    stepKm,
    supply,
  }: {
    dog: Dog;
    deck: DeckDog[];
    radiusKm: number | null;
    requested: number;
    stepKm: number | null;
    supply: SupplyCounts;
  }) {
    if (!dog.userId) return;

    try {
      captureEvent(dog.userId, ANALYTICS_EVENTS.DECK_SERVED, {
        beyond_radius_count: SuggestionService.#countByTier(
          deck,
          "beyond_radius",
        ),
        empty: deck.length === 0,
        primary_count: SuggestionService.#countByTier(deck, "primary"),
        radius_km: radiusKm,
        radius_step_km: stepKm,
        recycled_count: SuggestionService.#countByTier(deck, "recycled_pass"),
        requested,
        same_gender_count: SuggestionService.#countByTier(deck, "same_gender"),
        served: deck.length,
        supply_10km: supply.supply10km,
        supply_25km: supply.supply25km,
        supply_50km: supply.supply50km,
      });
    } catch {
      // A missing row in a chart, not a missing deck.
    }
  }

  /**
   * One page of the deck, with what the app needs to describe it honestly.
   *
   * The primary tier is the deck as it always was. Only when it comes back
   * short do the fallbacks run, each one relaxing exactly one thing and each
   * one limited to what is still missing, so a person with a full deck pays for
   * nothing and a person with an empty one gets dogs instead of a dead end.
   *
   * The radius fallback is a ladder rather than a jump: 25, 50, 100 and 300 km
   * in one query that orders by rung, then anywhere only if that came back
   * short, so a person in a thin area meets the nearest dogs first and the far
   * ones last.
   */
  static async getDeck(
    dog: Dog,
    limit: number,
    notIn: string[],
    // The caller usually has this already, and fetching it alongside the dog
    // costs nothing. Without it, it is read once, here.
    knownViewer?: DeckViewer,
  ): Promise<Deck> {
    if (!dog?.userId) {
      throw new Error("User ID is required");
    }

    const { userId } = dog;
    const preferredRadiusKm = SuggestionService.#getPreferredRadiusKm(dog);

    let viewerRead: Promise<DeckViewer> | undefined = knownViewer
      ? Promise.resolve(knownViewer)
      : undefined;
    const getViewer = () => {
      viewerRead ??= SuggestionService.#loadViewer(userId);
      return viewerRead;
    };

    // Needed up front only for a radius, whose bounds are built from it. The
    // app's own deck request already has it; without a radius it is read, if at
    // all, once the page turns out short.
    const radiusViewer = preferredRadiusKm === null ? null : await getViewer();
    const placedViewer =
      radiusViewer && isPlaced(radiusViewer) ? radiusViewer : null;
    const plans = SuggestionService.#buildPlans({
      dog,
      placedViewer,
      preferredRadiusKm,
    });

    const deck: DeckDog[] = [];
    const excludeIds = [...notIn];
    let stepKm: number | null = null;
    let reachedAnywhere = false;

    for (const plan of plans) {
      const remaining = limit - deck.length;
      if (remaining <= 0) break;

      // oxlint-disable-next-line no-await-in-loop -- Each tier excludes what the one before it served, so they cannot run in parallel without serving the same dog twice.
      const rows = await SuggestionService.#queryTier({
        dog,
        excludeIds,
        limit: remaining,
        preferences: plan.preferences,
        radius: plan.radius,
        rungs: plan.rungs,
        swipeHistory: plan.swipeHistory,
      });

      for (const row of rows) {
        deck.push({ ...row, deckTier: plan.tier });
        excludeIds.push(row.id);
      }

      if (plan.step?.km === ANYWHERE_STEP_KM) reachedAnywhere = true;

      if (plan.step && rows.length > 0) {
        // The widest rung that actually served a dog: the one the farthest of
        // them falls in, not the one the query was boxed at.
        const farthest = Math.max(...rows.map(({ distance }) => distance ?? 0));
        stepKm = plan.rungs
          ? (plan.rungs.find((rungKm) => farthest <= rungKm) ?? plan.step.km)
          : plan.step.km;
      }
    }

    // The supply is only worth measuring when the page came back short: it is
    // a scan, and a full page has already answered the question it exists for.
    // The city rides along with the viewer, which is already read for anyone
    // with a radius and is read here for anyone whose page was short.
    const short = deck.length < limit;
    const viewer = short || viewerRead ? await getViewer() : null;
    const supply =
      short && viewer
        ? await SuggestionService.#getSupplyCounts(dog, viewer)
        : UNKNOWN_SUPPLY;

    SuggestionService.#reportDeckServed({
      deck,
      dog,
      // The radius that was actually applied. A slider parked at the far end
      // filters nothing and skips the radius rungs, so reporting the raw
      // preference there would describe a deck that was never narrowed.
      radiusKm: preferredRadiusKm,
      requested: limit,
      stepKm,
      supply,
    });

    const items = SuggestionService.#anonimizeDistances(deck);

    return {
      items,
      meta: SuggestionService.#describeDeck({
        items,
        preferredRadiusKm,
        reachedAnywhere,
        supply,
        viewer,
      }),
    };
  }

  /**
   * The tiers of the deck in the order they run: the primary one, the radius
   * ladder for someone with a radius and a place to measure it from, then the
   * fallbacks that each relax one thing.
   */
  static #buildPlans({
    dog,
    placedViewer,
    preferredRadiusKm,
  }: {
    dog: Dog;
    placedViewer: PlacedViewer | null;
    preferredRadiusKm: number | null;
  }): Plan[] {
    const genderCondition = SuggestionService.#buildGenderCondition(dog);
    const attributeConditions =
      SuggestionService.#buildAttributeConditions(dog);
    // A viewer who is not placed has no radius to measure from, so the radius
    // lets everyone through, as it always has.
    const radiusConditions =
      preferredRadiusKm === null || !placedViewer
        ? []
        : [
            SuggestionService.#buildRadiusCondition(
              preferredRadiusKm,
              placedViewer,
            ),
          ];
    const radius =
      placedViewer && preferredRadiusKm !== null
        ? { km: preferredRadiusKm, viewer: placedViewer }
        : undefined;

    const unswiped = SuggestionService.#buildUnswipedCondition(dog);
    const recycled = SuggestionService.#buildRecycledPassCondition(
      dog,
      new Date(Date.now() - PASS_COOLDOWN_DAYS * DAY_IN_MS),
    );

    // Only a person with a radius, and a place to measure it from, has anything
    // to widen. The bounded rungs (25, 50, 100 and 300 km, minus any the radius
    // already covers) are ONE query boxed at the widest of them and ordered by
    // rung, so a thin city pays for one scan instead of four and still meets
    // its nearest dogs first. The last step drops the radius altogether and
    // only runs when that one came back short. For a viewer who is not placed
    // the primary tier already let everyone through, so nothing is left to add.
    const rungs =
      preferredRadiusKm === null ? [] : getRadiusSteps(preferredRadiusKm);
    const widestRung = rungs.at(-1);
    const radiusSteps: Plan[] =
      preferredRadiusKm === null || !placedViewer || widestRung === undefined
        ? []
        : [
            {
              preferences: SuggestionService.#joinConditions([
                genderCondition,
                ...attributeConditions,
                SuggestionService.#buildRadiusCondition(
                  widestRung,
                  placedViewer,
                ),
              ]),
              radius: { km: widestRung, viewer: placedViewer },
              rungs,
              step: { km: widestRung },
              swipeHistory: unswiped,
              tier: "beyond_radius" as const,
            },
            {
              preferences: SuggestionService.#joinConditions([
                genderCondition,
                ...attributeConditions,
              ]),
              step: { km: ANYWHERE_STEP_KM },
              swipeHistory: unswiped,
              tier: "beyond_radius" as const,
            },
          ];

    const plans: Plan[] = [
      {
        preferences: SuggestionService.#joinConditions([
          genderCondition,
          ...attributeConditions,
          ...radiusConditions,
        ]),
        radius,
        swipeHistory: unswiped,
        tier: "primary",
      },
      ...radiusSteps,
      {
        preferences: SuggestionService.#joinConditions([
          ...attributeConditions,
          ...radiusConditions,
        ]),
        radius,
        swipeHistory: unswiped,
        tier: "same_gender",
      },
      {
        preferences: SuggestionService.#joinConditions([
          genderCondition,
          ...attributeConditions,
          ...radiusConditions,
        ]),
        radius,
        swipeHistory: recycled,
        tier: "recycled_pass",
      },
    ];

    return plans;
  }

  /** What the app is told about the deck, next to the dogs. See `DeckMeta`. */
  static #describeDeck({
    items,
    preferredRadiusKm,
    reachedAnywhere,
    supply,
    viewer,
  }: {
    items: DogSafeSchema[];
    preferredRadiusKm: number | null;
    reachedAnywhere: boolean;
    supply: SupplyCounts;
    viewer: DeckViewer | null;
  }): DeckMeta {
    return {
      city: viewer?.city ?? null,
      farthestServedKm: items.reduce<number | null>(
        (farthest, { distance }) =>
          typeof distance === "number" && distance > (farthest ?? -1)
            ? distance
            : farthest,
        null,
      ),
      preferredRadiusKm,
      reachedAnywhere,
      reason: getShortReason({
        matching25km: supply.matching25km,
        supply25km: supply.supply25km,
        unswiped25km: supply.unswiped25km,
      }),
      supply:
        supply.supply10km === null ||
        supply.supply25km === null ||
        supply.supply50km === null
          ? null
          : {
              within10km: supply.supply10km,
              within25km: supply.supply25km,
              within50km: supply.supply50km,
            },
    };
  }

  /** The deck without its description, for callers that only want the dogs. */
  static async getPotentialMatches(
    dog: Dog,
    limit: number,
    notIn: string[],
    knownViewer?: DeckViewer,
    // Widened to the schema on purpose: `deckTier` is optional there, so the
    // deck and `dog.get` stay one type on the client rather than two that
    // differ by a field the app is free to ignore.
  ): Promise<DogSafeSchema[]> {
    const { items } = await SuggestionService.getDeck(
      dog,
      limit,
      notIn,
      knownViewer,
    );

    return items;
  }

  /** Where the viewer is and what they call it, for the rungs and the banner. */
  static async #loadViewer(userId: string): Promise<DeckViewer> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { city: true, latitude: true, longitude: true },
    });

    return {
      city: user?.city ?? null,
      latitude: user?.latitude ?? null,
      longitude: user?.longitude ?? null,
    };
  }
}
