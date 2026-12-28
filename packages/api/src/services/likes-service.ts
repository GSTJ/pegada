import prisma from "@pegada/database";
import {
  AccountBlockedError,
  DogProfileRequiredError,
} from "@pegada/shared/errors/errors";
import { IMAGE_STATUS } from "@pegada/shared/schemas/dog-schema";
import { PlanType, Prisma, ReportTargetType, SwipeType } from "@prisma/client";

import { dogSelect } from "../dtos/dog-dto";
import { transformDistanceBetweenUserAndDog } from "../shared/dog-distance";

/** Dogs per page for Premium. Three rows of the two column grid. */
export const LIKES_PAGE_SIZE = 24;

/** Blurred tiles a free user is shown, so the count has a picture to sit on. */
export const LIKES_PREVIEW_LIMIT = 6;

/**
 * What a free account is allowed to learn about the dogs that liked it: that
 * they exist and how many there are. Nothing about any one of them leaves the
 * server, not even a colour. The average colour of a photo is enough to match a
 * tile against the deck, which serves every dog's full blurhash, so the client
 * draws stock tiles and `previewCount` says how many.
 */
export type LikesReceivedLocked = {
  locked: true;
  count: number;
  /** How many stock tiles to draw: the count, capped. Derived from the count alone. */
  previewCount: number;
};

export type LikesReceivedUnlocked = {
  locked: false;
  count: number;
  items: ReturnType<typeof transformDistanceBetweenUserAndDog>[];
  nextCursor: string | null;
};

export type LikesReceived = LikesReceivedLocked | LikesReceivedUnlocked;

type Viewer = {
  plan: PlanType;
  latitude: number | null;
  longitude: number | null;
};

/**
 * `<lastPositiveAt in epoch ms>:<interest id>:<count>`. Keyset, so a page
 * boundary survives rows leaving the list. The count is the size of the list
 * when its first page was read, so the next pages repeat it instead of counting
 * again. It is optional: cursors handed out before it existed do not have it.
 */
export const LIKES_CURSOR_PATTERN =
  /^\d{1,16}:[A-Za-z0-9_-]{1,64}(?::\d{1,9})?$/;

const encodeCursor = (
  row: { id: string; lastPositiveAt: Date | null },
  count: number,
) => `${row.lastPositiveAt?.getTime() ?? 0}:${row.id}:${count}`;

const decodeCursor = (cursor: string) => {
  if (!LIKES_CURSOR_PATTERN.test(cursor)) return null;
  const [time, id, count] = cursor.split(":") as [string, string, string?];
  return {
    lastPositiveAt: new Date(Number(time)),
    id,
    count: count === undefined ? undefined : Number(count),
  };
};

export class LikesService {
  /**
   * Who is asking: their dog and their plan, read off the server's own records
   * so no caller can pass either in.
   */
  static async #resolve(userId: string) {
    const [user, dog] = await Promise.all([
      prisma.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: { plan: true, latitude: true, longitude: true },
      }),
      prisma.dog.findFirst({
        where: { userId, banned: false, deletedAt: null },
        select: { id: true },
      }),
    ]);

    if (!user) throw new AccountBlockedError();
    if (!dog) throw new DogProfileRequiredError();

    return { dogId: dog.id, viewer: user };
  }

  /**
   * The Likes You list for whoever is signed in. It resolves their dog and plan
   * itself so no caller can pass a plan in, which is the whole point: the shape
   * of the answer is decided here and nowhere upstream.
   */
  static async receivedForUser({
    userId,
    cursor,
    limit = LIKES_PAGE_SIZE,
  }: {
    userId: string;
    cursor?: string;
    limit?: number;
  }): Promise<LikesReceived> {
    const { dogId, viewer } = await LikesService.#resolve(userId);

    return LikesService.received({ dogId, userId, viewer, cursor, limit });
  }

  /**
   * Just the size of the list, for the tab badge. Same visibility rules as
   * `received`, and it says nothing a free account is not already told by
   * `received`, so it needs no plan check.
   *
   * With `max` it stops counting there, so an answer of `max` means "at least
   * that many". Without it the number is exact, which builds that do not send
   * `max` read out loud in the tab's accessibility label.
   */
  static async countForUser({ userId, max }: { userId: string; max?: number }) {
    const { dogId } = await LikesService.#resolve(userId);
    const scope = { dogId, userId };

    return {
      count: await (max === undefined
        ? LikesService.#count(scope)
        : LikesService.#countUpTo(scope, max)),
    };
  }

  static received({
    dogId,
    userId,
    viewer,
    cursor,
    limit = LIKES_PAGE_SIZE,
  }: {
    dogId: string;
    userId: string;
    viewer: Viewer;
    cursor?: string;
    limit?: number;
  }): Promise<LikesReceived> {
    // Plan is read off the server's own record, never off the request. Anything
    // that is not FREE counts as paid, the same rule `swipe-service` applies to
    // the daily like limit, so the two cannot disagree about who is Premium.
    if (viewer.plan === PlanType.FREE) {
      return LikesService.#locked({ dogId, userId });
    }

    return LikesService.#unlocked({ dogId, userId, viewer, cursor, limit });
  }

  /**
   * Who counts: dogs that liked or "maybe"d this dog, that this dog has not yet
   * answered, and that the deck would still show. The visibility rules are the
   * ones `SuggestionService` and `DogService.getDogById` apply, so a dog never
   * shows up here that could not be opened from the deck.
   *
   * Raw SQL on purpose. Prisma turns the shadowban check into an uncorrelated
   * `IN (SELECT "dogId" FROM "Image" WHERE status = ...)` over every image in
   * the table, where the deck's correlated `EXISTS` is an index-only probe of
   * `Image(dogId, status)` per candidate. With the `Interest(responderId,
   * lastPositiveAt, id)` index the page itself is one ordered range scan.
   *
   * Adoption, sample and showcase profiles are not a kind of Dog in this schema
   * and never send an Interest, so there is nothing to filter for them. If that
   * changes, this is the one place to exclude them.
   */
  static #receivedFrom(scope: { dogId: string; userId: string }) {
    return Prisma.sql`
      FROM "Interest"
      JOIN "Dog" ON "Dog"."id" = "Interest"."requesterId"
      JOIN "User" ON "User"."id" = "Dog"."userId"
      WHERE ${LikesService.#isWaiting(scope, Prisma.sql`"Dog"."id"`)}
      AND ${LikesService.#isVisible(scope)}
    `;
  }

  /**
   * The half of the rules that reads `Interest` alone: a like, not answered.
   *
   * `liker` is the column holding the liker's id. Both choices mean the same
   * dog, but Postgres plans them differently: matched on `Interest` instead of
   * `Dog`, the page query can read every like before it returns the first 24.
   */
  static #isWaiting({ dogId }: { dogId: string }, liker: Prisma.Sql) {
    return Prisma.sql`
      "Interest"."responderId" = ${dogId}
      AND "Interest"."swipeType" IN (
        ${SwipeType.INTERESTED}::"SwipeType",
        ${SwipeType.MAYBE}::"SwipeType"
      )
      AND "Interest"."deletedAt" IS NULL
      AND "Interest"."lastPositiveAt" IS NOT NULL
      /* Any answer of ours, a like or a pass, takes them off the list. A like
         also means a match already exists, so it belongs on Messages instead. */
      AND NOT EXISTS (
        SELECT 1 FROM "Interest" AS "Mine"
        WHERE "Mine"."requesterId" = ${dogId}
        AND "Mine"."responderId" = ${liker}
      )
    `;
  }

  /** The other half: the deck would still show this dog to this person. */
  static #isVisible({ userId }: { userId: string }) {
    return Prisma.sql`
      "Dog"."deletedAt" IS NULL
      AND "Dog"."banned" = false
      AND "User"."deletedAt" IS NULL
      /* Shadowban: at least one approved photo and no rejected one. */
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
      /* Reports carry no relation (see the Report model), so they join by id.
         Reporting from the app also passes the dog; this covers a report filed
         without one. */
      AND NOT EXISTS (
        SELECT 1 FROM "Report"
        WHERE "Report"."reporterId" = ${userId}
        AND (
          ("Report"."targetType" = ${ReportTargetType.DOG}::"ReportTargetType" AND "Report"."targetId" = "Dog"."id")
          OR ("Report"."targetType" = ${ReportTargetType.USER}::"ReportTargetType" AND "Report"."targetId" = "User"."id")
        )
      )
    `;
  }

  static async #count(scope: { dogId: string; userId: string }) {
    const [row] = await prisma.$queryRaw<[{ count: number }]>`
      SELECT COUNT(*)::int AS "count" ${LikesService.#receivedFrom(scope)}
    `;

    return row?.count ?? 0;
  }

  /**
   * `#count`, but it stops at `max`. The inner query drops the likes already
   * answered before any dog is looked up. A bare LIMIT is not enough: someone
   * who answered nearly all of their likes never reaches it, and pays for
   * every one. OFFSET 0 keeps Postgres from folding the inner query into the
   * joins, and unlike a MATERIALIZED CTE it still lets LIMIT stop it early.
   */
  static async #countUpTo(
    scope: { dogId: string; userId: string },
    max: number,
  ) {
    const [row] = await prisma.$queryRaw<[{ count: number }]>`
      SELECT COUNT(*)::int AS "count" FROM (
        SELECT 1
        FROM (
          SELECT "Interest"."requesterId"
          FROM "Interest"
          WHERE ${LikesService.#isWaiting(scope, Prisma.sql`"Interest"."requesterId"`)}
          OFFSET 0
        ) AS "Waiting"
        JOIN "Dog" ON "Dog"."id" = "Waiting"."requesterId"
        JOIN "User" ON "User"."id" = "Dog"."userId"
        WHERE ${LikesService.#isVisible(scope)}
        LIMIT ${max}
      ) AS "Counted"
    `;

    return row?.count ?? 0;
  }

  static async #locked(scope: {
    dogId: string;
    userId: string;
  }): Promise<LikesReceivedLocked> {
    // One query, and nothing but a number comes out of it.
    const count = await LikesService.#count(scope);

    return {
      locked: true,
      count,
      previewCount: Math.min(count, LIKES_PREVIEW_LIMIT),
    };
  }

  static async #unlocked({
    dogId,
    userId,
    viewer,
    cursor,
    limit,
  }: {
    dogId: string;
    userId: string;
    viewer: Viewer;
    cursor?: string;
    limit: number;
  }): Promise<LikesReceivedUnlocked> {
    const scope = { dogId, userId };
    const decoded = cursor ? decodeCursor(cursor) : null;
    // A row comparison, not the same thing spelled with OR: the index can start
    // reading at the cursor, where OR walks every like newer than it.
    const afterCursor = decoded
      ? Prisma.sql`AND ("Interest"."lastPositiveAt", "Interest"."id") < (${decoded.lastPositiveAt}, ${decoded.id})`
      : Prisma.empty;

    // The count always covers the whole list, and it is by far the dearest of
    // the three queries here, so only the first page runs it. The cursor carries
    // it to the next ones. The others are the ids of one page (one extra to know
    // whether there is a next) and the dogs.
    const [count, rows] = await Promise.all([
      decoded?.count ?? LikesService.#count(scope),
      prisma.$queryRaw<
        { id: string; requesterId: string; lastPositiveAt: Date }[]
      >`
        SELECT "Interest"."id", "Interest"."requesterId", "Interest"."lastPositiveAt"
        ${LikesService.#receivedFrom(scope)}
        ${afterCursor}
        ORDER BY "Interest"."lastPositiveAt" DESC, "Interest"."id" DESC
        LIMIT ${limit + 1}
      `,
    ]);

    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const dogs =
      page.length > 0
        ? await prisma.dog.findMany({
            where: { id: { in: page.map((row) => row.requesterId) } },
            select: dogSelect,
          })
        : [];
    const dogsById = new Map(dogs.map((dog) => [dog.id, dog]));

    return {
      locked: false,
      count,
      items: page.flatMap((row) => {
        const dog = dogsById.get(row.requesterId);
        return dog ? [transformDistanceBetweenUserAndDog(dog, viewer)] : [];
      }),
      nextCursor:
        rows.length > limit && last ? encodeCursor(last, count) : null,
    };
  }
}
