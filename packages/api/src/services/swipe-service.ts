import type { DogService } from "./dog-service";
import type { Language } from "@pegada/shared/i18n/types/types";
import type { Prisma } from "@prisma/client";

import prisma from "@pegada/database";
import {
  AccountBlockedError,
  DogUnavailableError,
  LikeLimitReachedError,
} from "@pegada/shared/errors/errors";
import { IMAGE_STATUS } from "@pegada/shared/schemas/dog-schema";
import { PlanType } from "@prisma/client";
import { addDays } from "date-fns/addDays";
import { subDays } from "date-fns/subDays";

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
            sendLikeNotification: false,
          };
        }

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
            sendLikeNotification: canSendNotifications,
          };
        }

        const { match, notification, created, participants } =
          await matchService.createMatch(requester.id, responderId, tx);

        return {
          interest,
          match,
          matchParticipants: created ? participants : null,
          matchNotification: notification,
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

    return result.match
      ? { interest: result.interest, match: result.match }
      : { interest: result.interest };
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

    const interest = await db.interest.upsert({
      where: {
        requesterId_responderId: { requesterId, responderId },
      },
      create: {
        requesterId,
        responderId,
        swipeType,
        lastPositiveAt,
      },
      update: {
        swipeType,
        deletedAt: null,
        lastPositiveAt,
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
