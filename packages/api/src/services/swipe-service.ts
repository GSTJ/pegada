import type { DogService } from "./dog-service";
import type { Language } from "@pegada/shared/i18n/types/types";

import prisma from "@pegada/database";
import {
  AccountBlockedError,
  DogProfileRequiredError,
  DogUnavailableError,
  LikeLimitReachedError,
  PremiumRequiredError,
  SwipeUndoNotAllowedError,
} from "@pegada/shared/errors/errors";
import { IMAGE_STATUS } from "@pegada/shared/schemas/dog-schema";
import { PlanType, Prisma } from "@prisma/client";
import { addDays } from "date-fns/addDays";
import { subDays } from "date-fns/subDays";
import { z } from "zod";

import { sendError } from "../errors/errors";
import { config } from "../shared/config";
import { getEffectivePlan } from "./effective-plan";
import { resolveRecipientLanguage } from "../shared/recipient-language";
import MatchService from "./match-service";
import PaymentService from "./payment-service";
import { PushNotificationService } from "./push-notification-service";
import { TranslationService } from "./translation-service";

type InterestDatabase = Pick<Prisma.TransactionClient, "interest">;
type QuotaDatabase = Pick<Prisma.TransactionClient, "interest" | "user">;

const lockTransaction = async (db: Prisma.TransactionClient, key: string) => {
  await db.$queryRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text
  `;
};

const swipePairKey = (firstDogId: string, secondDogId: string) =>
  [firstDogId, secondDogId].sort().join(":");

/**
 * How long after a swipe it can be taken back. Long enough to catch a slip and
 * short enough that it is still the swipe the person just made.
 */
export const UNDO_WINDOW_MS = 10 * 60 * 1000;

/**
 * How long a like push for one pair is remembered. A rewind removes the row,
 * and the like that follows it is a new row, so the memory has to live outside
 * it or every undo and re-like would buzz the other person again.
 */
const LIKE_PUSH_MEMORY_MS = 24 * 60 * 60 * 1000;

/**
 * What an Interest looked like before its latest swipe, kept on the row so a
 * rewind can put it back. `created` means the swipe made the row, so undoing it
 * removes the row; `updated` carries what the swipe replaced.
 *
 * `swipedAt` is when the swipe happened. The undo window and the "is this the
 * latest swipe" check read it instead of `updatedAt`, which also moves when a
 * dog is deleted or anything else touches the row, and would make an old swipe
 * look new.
 */
const previousStateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("created"), swipedAt: z.string() }),
  z.object({
    kind: z.literal("updated"),
    swipedAt: z.string(),
    swipeType: z.enum(["NOT_INTERESTED", "MAYBE", "INTERESTED"]),
    lastPositiveAt: z.string().nullable(),
    deletedAt: z.string().nullable(),
  }),
]);

type PreviousState = z.infer<typeof previousStateSchema>;

/** Null for a row nothing was recorded on, or one that was already rewound. */
const parsePreviousState = (value: Prisma.JsonValue | null) => {
  const parsed = previousStateSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
};

/**
 * What the app shows as "likes left". Premium users have no allowance, and
 * `Infinity` does not survive JSON (it arrives as `null` on its own), so the
 * absence of a limit is spelled out as `null` here rather than left to the
 * serializer.
 */
const toRemainingLikes = (remainingSwipes: number) =>
  Number.isFinite(remainingSwipes) ? Math.max(0, remainingSwipes) : null;

export class SwipeService {
  language?: Language;

  constructor(props: { language?: Language }) {
    this.language = props.language;
  }

  async sendLikeNotification(dogId: string) {
    try {
      const dog = await prisma.dog.findFirst({
        where: {
          id: dogId,
          banned: false,
          deletedAt: null,
          user: { deletedAt: null },
        },
        include: { user: true },
      });

      if (!dog?.user.pushToken) return;

      // The like is for the dog's owner, so it is written in their language.
      const lng = resolveRecipientLanguage(dog.user, this.language);

      await PushNotificationService.enqueuePushNotification({
        to: dog.user.pushToken,
        title: TranslationService.translate("server:notification.like.title", {
          lng,
          replace: { name: dog.name },
        }),
        body: TranslationService.translate("server:notification.like.body", {
          lng,
        }),
        // Gives the like push the same shape as the match and chat pushes so a
        // tap resolves to a known destination instead of an unknown link.
        data: { url: "like" },
        userId: dog.user.id,
        pushKind: "like",
      });
    } catch (error) {
      sendError(error);
    }
  }

  /**
   * A PREMIUM row that reads as FREE (past `premiumUntil` and its grace
   * buffer) is either a subscriber who really lapsed or a payer whose RENEWAL
   * webhook never landed. The row cannot tell those apart, so once, before the
   * swipe is refused, ask RevenueCat. If they are paying, the sync moves
   * `premiumUntil` forward and the quota read that follows sees it.
   *
   * Never throws: RevenueCat being slow or down must not turn a swipe into an
   * error, and the quota falls back to the effective plan as it was. Runs
   * before the swipe transaction opens so the network call is not holding it.
   * With no `REVENUECAT_SECRET_API_KEY` it does nothing at all.
   */
  static async recoverLapsedPremium(userId: string) {
    if (!config.REVENUECAT_SECRET_API_KEY) return;

    try {
      const user = await prisma.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: { plan: true, premiumUntil: true },
      });

      if (user?.plan !== PlanType.PREMIUM) return;
      if (getEffectivePlan(user) !== PlanType.FREE) return;

      await new PaymentService().syncFromRevenueCat(userId);
    } catch (error) {
      sendError(error, { scope: "swipe.recoverLapsedPremium" });
    }
  }

  async getRemainingDailyLikes({
    userId,
    db = prisma,
  }: {
    userId: string;
    db?: QuotaDatabase;
  }) {
    const user = await db.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { plan: true, premiumUntil: true },
    });

    if (!user) throw new AccountBlockedError();

    // Read off `config` here rather than captured at module scope, so a test
    // can move the ceiling the same way an operator moves the variable. The
    // environment itself is parsed once at boot, so a change to the variable
    // reaches this line on the next deploy.
    const likeLimit = config.FREE_DAILY_LIKE_LIMIT;

    // Only apply daily swipe limit to free users. The effective plan, not the
    // raw one: a PREMIUM row whose paid-through date is long past is a missed
    // EXPIRATION webhook, and it should not stay unlimited forever.
    if (getEffectivePlan(user) !== PlanType.FREE) {
      return { likeLimit, remainingSwipes: Infinity };
    }

    const windowStart = subDays(new Date(), 1);
    const dailyLikeCount = await db.interest.findMany({
      where: {
        requester: { userId },
        lastPositiveAt: { gte: windowStart },
      },
      orderBy: { lastPositiveAt: "desc" },
      select: { lastPositiveAt: true },
      take: likeLimit,
    });

    const remainingSwipes = likeLimit - dailyLikeCount.length;

    if (remainingSwipes > 0) return { likeLimit, remainingSwipes };

    // If the user has reached their daily swipe limit, return the time at which the limit will reset
    const oldestLike = dailyLikeCount.at(-1);
    if (!oldestLike?.lastPositiveAt) return { likeLimit, remainingSwipes };

    return {
      likeLimit,
      remainingSwipes,
      likeLimitResetAt: addDays(oldestLike.lastPositiveAt, 1),
    };
  }

  /**
   * The allowance as the app reads it: how many likes are left in the rolling
   * 24 hours, or `null` when the user has no limit. Same window, same count as
   * the check that rejects a swipe, so the number on screen and the swipe that
   * gets refused can never disagree.
   */
  async getLikeQuota({
    userId,
    db = prisma,
  }: {
    userId: string;
    db?: QuotaDatabase;
  }) {
    const { likeLimit, remainingSwipes } = await this.getRemainingDailyLikes({
      userId,
      db,
    });

    return { likeLimit, remainingLikes: toRemainingLikes(remainingSwipes) };
  }

  /**
   * Takes back the swipe on `responderId`, for Premium.
   *
   * Only the latest swipe, only inside {@link UNDO_WINDOW_MS}, and never one
   * that made or unmade a match (that is what unmatching is for). A row the
   * swipe created is removed; one it changed goes back to the swipe type and
   * timestamps it had, so the like it counted is refunded because the quota
   * is read off these rows.
   *
   * Safe to repeat. It runs under the same locks as a swipe, and once the swipe
   * is undone there is nothing recorded to undo, so a second call, or a double
   * tap, answers `undone: false` and changes nothing. A like push that already
   * went out cannot be recalled, but the recipient's Likes You no longer lists
   * it.
   */
  async undoSwipe({
    responderId,
    userId,
  }: {
    responderId: string;
    userId: string;
  }) {
    const user = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { plan: true },
    });

    if (!user) throw new AccountBlockedError();
    // The same source as the like quota: `plan` on the user row.
    // TODO(rc-plan-sync): switch to getEffectivePlan when it lands, here and in
    // getRemainingDailyLikes together so the two can never disagree.
    if (user.plan === PlanType.FREE) throw new PremiumRequiredError();

    const requester = await prisma.dog.findFirst({
      where: { userId, banned: false, deletedAt: null },
      select: { id: true },
    });

    if (!requester) throw new DogProfileRequiredError();

    return prisma.$transaction(
      async (tx) => {
        await lockTransaction(tx, `swipe-user:${userId}`);
        await lockTransaction(
          tx,
          `swipe-pair:${swipePairKey(requester.id, responderId)}`,
        );

        const interest = await tx.interest.findUnique({
          where: {
            requesterId_responderId: {
              requesterId: requester.id,
              responderId,
            },
          },
        });

        const previous = interest
          ? parsePreviousState(interest.previousState)
          : null;

        if (!interest || !previous) {
          return {
            undone: false,
            ...(await this.getLikeQuota({ userId, db: tx })),
          };
        }

        const swipedAt = new Date(previous.swipedAt);

        if (Date.now() - swipedAt.getTime() > UNDO_WINDOW_MS) {
          throw new SwipeUndoNotAllowedError("expired");
        }

        // Anything swiped after this one still carries its own `swipedAt`, which
        // an undo clears, so what is left here is exactly the swipes still
        // standing. `updatedAt` only narrows the read: it is never earlier than
        // the swipe it belongs to.
        const laterRows = await tx.interest.findMany({
          where: {
            requesterId: requester.id,
            id: { not: interest.id },
            updatedAt: { gte: swipedAt },
            previousState: { not: Prisma.DbNull },
          },
          select: { previousState: true },
          take: 50,
        });

        const newerSwipe = laterRows.some((row) => {
          const rowPrevious = parsePreviousState(row.previousState);

          return rowPrevious && new Date(rowPrevious.swipedAt) > swipedAt;
        });

        if (newerSwipe) throw new SwipeUndoNotAllowedError("not_latest");

        // A match that is live, or one this very swipe closed, is not this
        // swipe's to undo: putting the interest back would leave the two out of
        // step with each other.
        const match = await tx.match.findFirst({
          where: {
            OR: [
              { requesterId: requester.id, responderId },
              { requesterId: responderId, responderId: requester.id },
            ],
            AND: {
              OR: [{ deletedAt: null }, { deletedAt: { gte: swipedAt } }],
            },
          },
          select: { id: true },
        });

        if (match) throw new SwipeUndoNotAllowedError("match");

        if (previous.kind === "created") {
          await tx.interest.delete({ where: { id: interest.id } });
        } else {
          await tx.interest.update({
            where: { id: interest.id },
            data: {
              swipeType: previous.swipeType,
              lastPositiveAt: previous.lastPositiveAt
                ? new Date(previous.lastPositiveAt)
                : null,
              deletedAt: previous.deletedAt
                ? new Date(previous.deletedAt)
                : null,
              previousState: Prisma.DbNull,
            },
          });
        }

        return {
          undone: true,
          ...(await this.getLikeQuota({ userId, db: tx })),
        };
      },
      { timeout: 10_000 },
    );
  }

  async swipeDog({
    requester,
    responderId,
    swipeType,
    userId,
  }: {
    requester: NonNullable<
      Awaited<ReturnType<(typeof DogService)["getFullDogByUserId"]>>
    >;
    responderId: string;
    swipeType: "NOT_INTERESTED" | "MAYBE" | "INTERESTED";
    userId: string;
  }) {
    if (responderId === requester.id) throw new DogUnavailableError();

    const isRequesterShadowbanned = requester.images.some(
      (image) => image.status === "REJECTED",
    );
    const requesterHasImages = requester.images.some(
      (image) => image.status === "APPROVED",
    );
    const canSendNotifications = !isRequesterShadowbanned && requesterHasImages;
    const matchService = new MatchService({ language: this.language });

    // Only a like can hit the limit, and a pass never needs the plan.
    if (swipeType !== "NOT_INTERESTED") {
      await SwipeService.recoverLapsedPremium(userId);
    }

    const result = await prisma.$transaction(
      async (tx) => {
        await lockTransaction(tx, `swipe-user:${userId}`);
        await lockTransaction(
          tx,
          `swipe-pair:${swipePairKey(requester.id, responderId)}`,
        );

        const activeRequester = await tx.dog.findFirst({
          where: {
            id: requester.id,
            userId,
            banned: false,
            deletedAt: null,
            user: { deletedAt: null },
          },
          select: { id: true },
        });

        if (!activeRequester) throw new AccountBlockedError();

        const responder = await tx.dog.findFirst({
          where: {
            id: responderId,
            banned: false,
            deletedAt: null,
            user: { deletedAt: null },
            images: {
              some: { status: IMAGE_STATUS.APPROVED },
              none: { status: IMAGE_STATUS.REJECTED },
            },
          },
          select: { id: true },
        });

        if (!responder) throw new DogUnavailableError();

        let newlyCounted = false;

        if (swipeType !== "NOT_INTERESTED") {
          const alreadyCounted = await tx.interest.findUnique({
            where: {
              requesterId_responderId: {
                requesterId: requester.id,
                responderId,
              },
              lastPositiveAt: { gte: subDays(new Date(), 1) },
            },
            select: { id: true },
          });

          newlyCounted = !alreadyCounted;

          if (!alreadyCounted) {
            const remainingDailyLikes = await this.getRemainingDailyLikes({
              userId,
              db: tx,
            });

            if (remainingDailyLikes.likeLimitResetAt) {
              throw new LikeLimitReachedError({
                likeLimit: remainingDailyLikes.likeLimit,
                likeLimitResetAt: remainingDailyLikes.likeLimitResetAt,
              });
            }
          }
        }

        const { interest } = await SwipeService.createOrUpdateInterest(
          requester.id,
          responderId,
          swipeType,
          tx,
        );

        if (swipeType === "NOT_INTERESTED") {
          await tx.match.updateMany({
            where: {
              deletedAt: null,
              OR: [
                { requesterId: requester.id, responderId },
                { requesterId: responderId, responderId: requester.id },
              ],
            },
            data: { deletedAt: new Date() },
          });

          return {
            interest,
            match: null,
            matchParticipants: null,
            matchNotification: null,
            quota: null,
            sendLikeNotification: false,
          };
        }

        // Read after the write and inside the same transaction, so a like that
        // just used the last of the allowance reports zero rather than one.
        const quota = await this.getLikeQuota({ userId, db: tx });

        const hasMutualInterest = await SwipeService.checkForMutualInterest(
          responderId,
          requester.id,
          tx,
        );

        if (!hasMutualInterest) {
          return {
            interest,
            match: null,
            matchParticipants: null,
            matchNotification: null,
            quota,
            // Only a like that counts against the allowance for the first time
            // buzzes the other person, and only once a day per pair: a rewind
            // and a re-like is the same like, not a new one.
            sendLikeNotification:
              canSendNotifications &&
              newlyCounted &&
              (await SwipeService.claimLikePush(tx, requester.id, responderId)),
          };
        }

        const { match, notification, created, participants } =
          await matchService.createMatch(requester.id, responderId, tx);

        return {
          interest,
          match,
          matchParticipants: created ? participants : null,
          matchNotification: notification,
          quota,
          sendLikeNotification: false,
        };
      },
      { timeout: 10_000 },
    );

    // After the commit, so a rolled-back transaction cannot report a match that
    // does not exist. Synchronous and database-free — both users came back on
    // the row `createMatch` wrote — so there is no promise left running into a
    // serverless freeze, and `captureMatchCreated` swallows its own failures.
    if (result.matchParticipants && result.match) {
      MatchService.captureMatchCreated({
        matchId: result.match.id,
        participants: result.matchParticipants,
      });
    }

    if (result.matchNotification) {
      await matchService.sendMatchNotification(result.matchNotification);
    } else if (result.sendLikeNotification) {
      await this.sendLikeNotification(responderId);
    }

    // `remainingLikes` and `likeLimit` ride along on every like or maybe so the
    // app can keep its counter without a second request. A pass does not touch
    // the allowance, so it carries neither.
    // The rewind bookkeeping is the server's own, not part of the response.
    const { previousState: _previousState, ...interest } = result.interest;

    return {
      interest,
      ...result.quota,
      ...(result.match ? { match: result.match } : {}),
    };
  }

  /**
   * Whether a like push for this pair may go out now, remembering that it did.
   * Runs inside the swipe's transaction, under the pair lock, so two swipes
   * cannot both claim it.
   */
  static async claimLikePush(
    db: Pick<Prisma.TransactionClient, "likePush">,
    requesterId: string,
    responderId: string,
  ) {
    const key = { requesterId_responderId: { requesterId, responderId } };
    const sent = await db.likePush.findUnique({ where: key });

    if (sent && Date.now() - sent.sentAt.getTime() < LIKE_PUSH_MEMORY_MS) {
      return false;
    }

    await db.likePush.upsert({
      where: key,
      create: { requesterId, responderId },
      update: { sentAt: new Date() },
    });

    return true;
  }

  static async createOrUpdateInterest(
    requesterId: string,
    responderId: string,
    swipeType: "INTERESTED" | "MAYBE" | "NOT_INTERESTED",
    db: InterestDatabase = prisma,
  ) {
    const existingInterest = await db.interest.findUnique({
      where: {
        requesterId_responderId: { requesterId, responderId },
      },
    });

    const previousStatus = existingInterest?.swipeType ?? "";
    const recentPositiveAt =
      existingInterest?.lastPositiveAt &&
      existingInterest.lastPositiveAt >= subDays(new Date(), 1)
        ? existingInterest.lastPositiveAt
        : null;
    const lastPositiveAt =
      swipeType === "NOT_INTERESTED"
        ? existingInterest?.lastPositiveAt
        : (recentPositiveAt ?? new Date());

    // What this swipe is about to overwrite, kept so a Premium rewind can put
    // the row back the way it was.
    const swipedAt = new Date().toISOString();
    const previousState: PreviousState = existingInterest
      ? {
          kind: "updated",
          swipedAt,
          swipeType: existingInterest.swipeType,
          lastPositiveAt:
            existingInterest.lastPositiveAt?.toISOString() ?? null,
          deletedAt: existingInterest.deletedAt?.toISOString() ?? null,
        }
      : { kind: "created", swipedAt };

    const interest = await db.interest.upsert({
      where: {
        requesterId_responderId: { requesterId, responderId },
      },
      create: {
        requesterId,
        responderId,
        swipeType,
        lastPositiveAt,
        previousState,
      },
      update: {
        swipeType,
        deletedAt: null,
        lastPositiveAt,
        previousState,
      },
    });

    return { interest, previousStatus };
  }

  static async checkForMutualInterest(
    requesterId: string,
    responderId: string,
    db: InterestDatabase = prisma,
  ) {
    const mutualInterest = await db.interest.findFirst({
      where: {
        requesterId,
        responderId,
        swipeType: {
          in: ["INTERESTED", "MAYBE"],
        },
        deletedAt: null,
      },
    });

    return mutualInterest;
  }
}
