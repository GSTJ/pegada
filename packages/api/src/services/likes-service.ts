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
 * they exist, how many there are, and what colour each tile is. Nothing here
 * identifies a dog, and nothing here can be used to look one up.
 */
export type LikesPreview = { blurhash: string | null };

export type LikesReceivedLocked = {
  locked: true;
  count: number;
  previews: LikesPreview[];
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

/** `<lastPositiveAt in epoch ms>:<interest id>`. Keyset, so a page boundary survives rows leaving the list. */
export const LIKES_CURSOR_PATTERN = /^\d{1,16}:[A-Za-z0-9_-]{1,64}$/;

const encodeCursor = (row: { id: string; lastPositiveAt: Date | null }) =>
  `${row.lastPositiveAt?.getTime() ?? 0}:${row.id}`;

const decodeCursor = (cursor: string) => {
  if (!LIKES_CURSOR_PATTERN.test(cursor)) return null;
  const [time, id] = cursor.split(":") as [string, string];
  return { lastPositiveAt: new Date(Number(time)), id };
};

/**
 * Boil a blurhash down to its average colour.
 *
 * A blurhash is a header (the grid size and the AC scale), four characters of
 * average colour, then the detail. The deck serves the full hash for every dog
 * on it, so handing a free user the full hash of a dog that liked them would
 * let them match it against the deck and read off who it is. Keeping only the
 * average colour, as a 1x1 hash, leaves a tile that is still the right colour
 * and nothing worth comparing.
 */
export const toAverageColorBlurhash = (blurhash: string | null) => {
  if (!blurhash || !/^[\w#$%*+,\-.:;=?@[\]^{|}~]{6,}$/.test(blurhash)) {
    return null;
  }

  return `00${blurhash.slice(2, 6)}`;
};

export class LikesService {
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

    return LikesService.received({
      dogId: dog.id,
      userId,
      viewer: user,
      cursor,
      limit,
    });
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
   * lastPositiveAt DESC, id)` index the page itself is one ordered range scan.
   *
   * Adoption, sample and showcase profiles are not a kind of Dog in this schema
   * and never send an Interest, so there is nothing to filter for them. If that
   * changes, this is the one place to exclude them.
   */
  static #receivedFrom({ dogId, userId }: { dogId: string; userId: string }) {
    return Prisma.sql`
      FROM "Interest"
      JOIN "Dog" ON "Dog"."id" = "Interest"."requesterId"
      JOIN "User" ON "User"."id" = "Dog"."userId"
      WHERE "Interest"."responderId" = ${dogId}
      AND "Interest"."swipeType" IN (
        ${SwipeType.INTERESTED}::"SwipeType",
        ${SwipeType.MAYBE}::"SwipeType"
      )
      AND "Interest"."deletedAt" IS NULL
      AND "Interest"."lastPositiveAt" IS NOT NULL
      AND "Dog"."deletedAt" IS NULL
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
      /* Any answer of ours, a like or a pass, takes them off the list. A like
         also means a match already exists, so it belongs on Messages instead. */
      AND NOT EXISTS (
        SELECT 1 FROM "Interest" AS "Mine"
        WHERE "Mine"."requesterId" = ${dogId}
        AND "Mine"."responderId" = "Dog"."id"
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

  static async #locked(scope: {
    dogId: string;
    userId: string;
  }): Promise<LikesReceivedLocked> {
    const [count, rows] = await Promise.all([
      LikesService.#count(scope),
      prisma.$queryRaw<{ requesterId: string }[]>`
        SELECT "Interest"."requesterId" ${LikesService.#receivedFrom(scope)}
        ORDER BY "Interest"."lastPositiveAt" DESC, "Interest"."id" DESC
        LIMIT ${LIKES_PREVIEW_LIMIT}
      `,
    ]);

    // Dog ids stay in this function. The only thing read off each dog is the
    // blurhash of its first photo, and it leaves here as an average colour.
    const images =
      rows.length > 0
        ? await prisma.image.findMany({
            where: {
              dogId: { in: rows.map((row) => row.requesterId) },
              status: IMAGE_STATUS.APPROVED,
            },
            orderBy: { position: "asc" },
            select: { dogId: true, blurhash: true },
          })
        : [];
    const firstBlurhash = new Map<string, string | null>();
    for (const image of images) {
      if (!firstBlurhash.has(image.dogId)) {
        firstBlurhash.set(image.dogId, image.blurhash);
      }
    }

    return {
      locked: true,
      count,
      previews: rows.map((row) => ({
        blurhash: toAverageColorBlurhash(
          firstBlurhash.get(row.requesterId) ?? null,
        ),
      })),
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
    const afterCursor = decoded
      ? Prisma.sql`AND (
          "Interest"."lastPositiveAt" < ${decoded.lastPositiveAt}
          OR ("Interest"."lastPositiveAt" = ${decoded.lastPositiveAt} AND "Interest"."id" < ${decoded.id})
        )`
      : Prisma.empty;

    // The count always covers the whole list, so the tab badge does not drift
    // as the user scrolls. Three queries however long the page: the count, the
    // ids of one page (one extra to know whether there is a next), and the dogs.
    const [count, rows] = await Promise.all([
      LikesService.#count(scope),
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
      nextCursor: rows.length > limit && last ? encodeCursor(last) : null,
    };
  }
}
