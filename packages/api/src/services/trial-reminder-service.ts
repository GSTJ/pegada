import prisma from "@pegada/database";
import { Language } from "@pegada/shared/i18n/types/types";

import { sendError } from "../errors/errors";
import { resolveRecipientLanguage } from "../shared/recipient-language";
import { PushNotificationService } from "./push-notification-service";
import { localHourFor } from "./reengagement-service";
import { TranslationService } from "./translation-service";

/**
 * The reminder goes out when the trial has between 36 and 60 hours left, which
 * is "day 5 of a 7 day trial" with a day of slack on either side. The slack is
 * the point: the cron runs every hour, so a trial is inside the window for a
 * day of runs, which is what lets the run wait for the user's daytime and lets
 * one missed or failed invocation pass without costing anybody their reminder.
 * The claim below is what stops those runs sending more than one push.
 */
export const TRIAL_REMINDER_MIN_HOURS = 36;
export const TRIAL_REMINDER_MAX_HOURS = 60;

/** Bounds one invocation. A run only ever looks at trials ending in a day. */
export const MAX_TRIAL_REMINDERS_PER_RUN = 500;

/**
 * Where the claim lives: a key on the event's own `raw` payload. The table has
 * a JSON column that holds whatever we want to remember about the event, which
 * makes this the least invasive place for a one-bit flag: no column and no
 * migration on a table the webhook writes to.
 */
const SENT_KEY = "trialReminderSentAt";

const HOUR_MS = 60 * 60 * 1000;

const PLAY_STORE = "PLAY_STORE";

export type TrialReminderCandidate = {
  /** `SubscriptionEvent.id` of the trial's INITIAL_PURCHASE. */
  eventId: string;
  userId: string;
  pushToken: string;
  language: string | null;
  country: string | null;
  longitude: number | null;
  store: string | null;
  productId: string | null;
  currency: string | null;
  /** The store's `country_code` on the trial, which fixes the price tier. */
  countryCode: string | null;
  expirationAt: Date;
};

export type TrialReminderRunSummary = {
  candidates: number;
  sent: number;
  alreadySent: number;
  /** Outside the user's daytime, left unclaimed for a later hourly run. */
  deferred: number;
  failed: number;
};

type TrialRow = {
  id: string;
  userId: string;
  store: string | null;
  productId: string | null;
  currency: string | null;
  countryCode: string | null;
  expirationAt: Date;
  pushToken: string;
  language: string | null;
  country: string | null;
  longitude: number | null;
  productChanged: boolean;
  newProductId: string | null;
};

/**
 * Trials that are about to turn into a charge and have not been told so yet.
 *
 * "About to" means the trial's INITIAL_PURCHASE is the user's latest one, its
 * period type is TRIAL, it expires inside the reminder window, and nothing
 * after it says the user will not be charged. Cancelling during a trial sends a
 * CANCELLATION and the entitlement runs to the end, so a cancelled trial is
 * exactly the person who must not be reminded; an UNCANCELLATION turns them
 * back into a charge, so the latest of the lifecycle events decides.
 *
 * Every one of those rules lives in the query, ahead of the row cap. Filtering
 * after the cap let a run full of already-reminded or cancelled trials crowd
 * the ones that still needed a push out of the 500.
 *
 * A PRODUCT_CHANGE after the trial moves the subscriber to another plan, so the
 * charge is that plan's and not the trial's. The candidate carries which plan
 * that is (or that it could not be told).
 *
 * Idle until the store has a trial: with no TRIAL events there is nothing to
 * select, so shipping this ahead of the offer sends nothing.
 */
export const selectTrialReminderCandidates = async (
  now: Date,
  limit = MAX_TRIAL_REMINDERS_PER_RUN,
): Promise<TrialReminderCandidate[]> => {
  const windowStart = new Date(
    now.getTime() + TRIAL_REMINDER_MIN_HOURS * HOUR_MS,
  );
  const windowEnd = new Date(
    now.getTime() + TRIAL_REMINDER_MAX_HOURS * HOUR_MS,
  );

  const rows = await prisma.$queryRaw<TrialRow[]>`
    SELECT
      "trial"."id",
      "trial"."userId",
      "trial"."store",
      "trial"."productId",
      "trial"."currency",
      "trial"."raw"->>'country_code' AS "countryCode",
      "trial"."expirationAt",
      "User"."pushToken",
      "User"."language",
      "User"."country",
      "User"."longitude",
      EXISTS (
        SELECT 1 FROM "SubscriptionEvent" AS "change"
        WHERE "change"."userId" = "trial"."userId"
        AND "change"."id" <> "trial"."id"
        AND "change"."createdAt" > "trial"."createdAt"
        AND "change"."type" = 'PRODUCT_CHANGE'
      ) AS "productChanged",
      (
        SELECT "change"."raw"->>'new_product_id'
        FROM "SubscriptionEvent" AS "change"
        WHERE "change"."userId" = "trial"."userId"
        AND "change"."id" <> "trial"."id"
        AND "change"."createdAt" > "trial"."createdAt"
        AND "change"."type" = 'PRODUCT_CHANGE'
        ORDER BY "change"."createdAt" DESC, "change"."id" DESC
        LIMIT 1
      ) AS "newProductId"
    FROM "SubscriptionEvent" AS "trial"
    JOIN "User" ON "User"."id" = "trial"."userId"
    WHERE "trial"."type" = 'INITIAL_PURCHASE'
    AND "trial"."periodType" = 'TRIAL'
    AND "trial"."expirationAt" >= ${windowStart}
    AND "trial"."expirationAt" < ${windowEnd}
    AND NOT jsonb_exists("trial"."raw", ${SENT_KEY})
    /* An empty string is how a dead token is stored, see
       UserService.blacklistPushToken. */
    AND "User"."deletedAt" IS NULL
    AND "User"."pushToken" IS NOT NULL
    AND "User"."pushToken" <> ''
    /* A newer purchase supersedes this trial, whatever it was. */
    AND NOT EXISTS (
      SELECT 1 FROM "SubscriptionEvent" AS "newer"
      WHERE "newer"."userId" = "trial"."userId"
      AND "newer"."id" <> "trial"."id"
      AND "newer"."createdAt" > "trial"."createdAt"
      AND "newer"."type" = 'INITIAL_PURCHASE'
    )
    /* The latest of cancel, uncancel and expire decides. Cancelled or expired
       means no charge is coming. */
    AND COALESCE(
      (
        SELECT "outcome"."type"
        FROM "SubscriptionEvent" AS "outcome"
        WHERE "outcome"."userId" = "trial"."userId"
        AND "outcome"."id" <> "trial"."id"
        AND "outcome"."createdAt" > "trial"."createdAt"
        AND "outcome"."type" IN ('CANCELLATION', 'UNCANCELLATION', 'EXPIRATION')
        ORDER BY "outcome"."createdAt" DESC, "outcome"."id" DESC
        LIMIT 1
      ),
      'NONE'
    ) NOT IN ('CANCELLATION', 'EXPIRATION')
    ORDER BY "trial"."expirationAt" ASC
    LIMIT ${limit}
  `;

  return rows.map((row) => ({
    eventId: row.id,
    userId: row.userId,
    pushToken: row.pushToken,
    language: row.language,
    country: row.country,
    longitude: row.longitude,
    store: row.store,
    // After a plan change the charge is the new plan's. When RevenueCat did not
    // say which plan that is, the price is unknown, not the trial's.
    productId: row.productChanged ? row.newProductId : row.productId,
    currency: row.currency,
    countryCode: row.countryCode,
    expirationAt: row.expirationAt,
  }));
};

/**
 * Takes the one-shot flag on a trial. True for exactly one caller.
 *
 * A conditional write rather than read-then-write, so two runs that overlap
 * (a retried invocation, a slow run meeting the next one) cannot both pass.
 * Taken before the push is handed over: a crash in between costs one reminder,
 * and the other order costs a duplicate.
 */
export const claimTrialReminder = async (eventId: string, now: Date) => {
  const updated = await prisma.$executeRaw`
    UPDATE "SubscriptionEvent"
    SET "raw" = jsonb_set(
      "raw",
      ARRAY[${SENT_KEY}]::text[],
      to_jsonb(${now.toISOString()}::text),
      true
    )
    WHERE "id" = ${eventId}
    AND NOT jsonb_exists("raw", ${SENT_KEY})
  `;

  return updated === 1;
};

/**
 * Gives the flag back after the push could not be handed over, so the claim
 * does not turn a failed send into a reminder that never happens. Only removes
 * the flag this run wrote (matched on its timestamp), never one a later run
 * took.
 */
export const releaseTrialReminder = async (eventId: string, now: Date) => {
  await prisma.$executeRaw`
    UPDATE "SubscriptionEvent"
    SET "raw" = "raw" - ${SENT_KEY}::text
    WHERE "id" = ${eventId}
    AND "raw"->>${SENT_KEY}::text = ${now.toISOString()}
  `;
};

const DAY_MS = 24 * HOUR_MS;

export type TrialReminderPeriod = "month" | "year";

/**
 * Month or year, from how long a paid period of the product ran. A purchase
 * event carries both ends of the period it opened, which is the product's own
 * word on its length and does not depend on how the product id was spelled.
 * Anything that is not clearly one or the other (a week, a quarter) is null,
 * and the reminder then leaves the price out instead of printing a wrong unit.
 */
const periodOf = (
  purchasedAt: Date | null,
  expirationAt: Date | null,
): TrialReminderPeriod | null => {
  if (!purchasedAt || !expirationAt) return null;

  const days = (expirationAt.getTime() - purchasedAt.getTime()) / DAY_MS;

  if (days >= 27 && days <= 32) return "month";
  if (days >= 360 && days <= 370) return "year";
  return null;
};

export type PostTrialPrice = {
  amount: number;
  period: TrialReminderPeriod;
};

/**
 * What the subscriber will be charged when the trial ends, and per what.
 *
 * The trial's own event cannot answer: RevenueCat reports `price` as 0 for a
 * free trial. The price that follows is the one other subscribers of the same
 * product paid in the same currency and storefront country, read from our own
 * event log. Only first purchases (INITIAL_PURCHASE): a RENEWAL can carry a
 * grandfathered price from before a price change, which is not what a new
 * subscriber is about to pay. Production only, and the non-introductory period,
 * so a discount or a sandbox price never ends up in a message about money.
 * Null when there is no such event yet or its period is not a month or a year,
 * and the copy then says "charged" without a number instead of guessing one.
 */
export const findPostTrialPrice = async ({
  productId,
  currency,
  countryCode,
}: Pick<
  TrialReminderCandidate,
  "productId" | "currency" | "countryCode"
>): Promise<PostTrialPrice | null> => {
  if (!productId || !currency || !countryCode) return null;

  const event = await prisma.subscriptionEvent.findFirst({
    where: {
      productId,
      currency,
      environment: "PRODUCTION",
      type: "INITIAL_PURCHASE",
      periodType: "NORMAL",
      price: { gt: 0 },
      raw: { path: ["country_code"], equals: countryCode },
    },
    orderBy: { purchasedAt: "desc" },
    select: { price: true, purchasedAt: true, expirationAt: true },
  });

  if (event?.price === null || event?.price === undefined) return null;

  const period = periodOf(event.purchasedAt, event.expirationAt);

  return period ? { amount: event.price, period } : null;
};

/** "R$ 19,90" for pt-BR and "R$19.90" for en-US, from the same number. */
export const formatPrice = (
  amount: number,
  currency: string,
  language: Language,
): string | null => {
  try {
    return new Intl.NumberFormat(language, {
      style: "currency",
      currency,
    }).format(amount);
  } catch {
    // An invalid ISO code throws a RangeError. A reminder without a price is
    // better than no reminder, and far better than a wrong one.
    return null;
  }
};

type TrialReminderCopyKey =
  | "server:notification.trialReminder.title"
  | "server:notification.trialReminder.body"
  | "server:notification.trialReminder.bodyNoPrice"
  | "server:notification.trialReminder.bodyPlay"
  | "server:notification.trialReminder.bodyPlayNoPrice"
  | "server:notification.trialReminder.perMonth"
  | "server:notification.trialReminder.perYear";

const bodyKey = (
  store: string | null,
  hasPrice: boolean,
): TrialReminderCopyKey => {
  if (store === PLAY_STORE) {
    return hasPrice
      ? "server:notification.trialReminder.bodyPlay"
      : "server:notification.trialReminder.bodyPlayNoPrice";
  }

  return hasPrice
    ? "server:notification.trialReminder.body"
    : "server:notification.trialReminder.bodyNoPrice";
};

/**
 * The push for one trial. The cancel instruction follows the store the trial
 * was bought in, because "Settings" is right on an iPhone and wrong on Android.
 */
export const buildTrialReminder = ({
  candidate,
  price,
}: {
  candidate: TrialReminderCandidate;
  price: PostTrialPrice | null;
}) => {
  // No sender here, so someone with no language and no country on file is read
  // as pt-BR, the same reading every cron-driven push takes.
  const lng = resolveRecipientLanguage(candidate, Language.PtBr);

  const amount =
    price && candidate.currency
      ? formatPrice(price.amount, candidate.currency, lng)
      : null;

  // The period goes right after the amount ("R$ 199,90/ano"), so the number is
  // never read as a one-off charge.
  const formatted =
    amount && price
      ? TranslationService.translate(
          price.period === "year"
            ? "server:notification.trialReminder.perYear"
            : "server:notification.trialReminder.perMonth",
          { lng, replace: { price: amount } },
        )
      : null;

  return {
    title: TranslationService.translate(
      "server:notification.trialReminder.title",
      { lng },
    ),
    body: TranslationService.translate(
      bodyKey(candidate.store, formatted !== null),
      { lng, replace: { price: formatted } },
    ),
  };
};

/**
 * The reminder goes out between 10:00 and 20:00 where the user is (the run is
 * hourly and a trial stays eligible for 24 hours, so there is always such an
 * hour inside the window). Same longitude based clock the re-engagement cron
 * uses, with its America/Sao_Paulo fallback for users without coordinates.
 */
export const QUIET_HOURS_START = 10;
export const QUIET_HOURS_END = 20;

export const isDaytimeFor = (longitude: number | null, now: Date): boolean => {
  const hour = localHourFor(longitude, now);
  return hour >= QUIET_HOURS_START && hour <= QUIET_HOURS_END;
};

export class TrialReminderService {
  /**
   * One pass of the cron. Safe to run as often as you like: the claim makes a
   * second pass over the same trial a no-op.
   */
  static async run(now: Date = new Date()): Promise<TrialReminderRunSummary> {
    const summary: TrialReminderRunSummary = {
      candidates: 0,
      sent: 0,
      alreadySent: 0,
      deferred: 0,
      failed: 0,
    };

    const candidates = await selectTrialReminderCandidates(now);
    summary.candidates = candidates.length;

    // In sequence: each one is a write and a queue publish, and the claim is
    // what makes the count exact, so there is nothing to gain from racing them.
    // `reduce` over a promise chain rather than a loop: same order, and each
    // step still waits for the one before it.
    await candidates.reduce(async (previous, candidate) => {
      await previous;

      // Not claimed, so the next hourly run looks at them again.
      if (!isDaytimeFor(candidate.longitude, now)) {
        summary.deferred += 1;
        return;
      }

      try {
        const result = await TrialReminderService.#remind(candidate, now);
        if (result === "sent") summary.sent += 1;
        else summary.alreadySent += 1;
      } catch (error) {
        summary.failed += 1;
        sendError(error, {
          scope: "trial-reminder-service.run",
          subscriptionEventId: candidate.eventId,
        });
      }
    }, Promise.resolve());

    return summary;
  }

  static async #remind(
    candidate: TrialReminderCandidate,
    now: Date,
  ): Promise<"sent" | "already-sent"> {
    // Everything that can fail on its own happens before the claim, so an
    // error in the price lookup leaves the reminder for the next run.
    const price = await findPostTrialPrice(candidate);
    const { title, body } = buildTrialReminder({ candidate, price });

    if (!(await claimTrialReminder(candidate.eventId, now))) {
      return "already-sent";
    }

    try {
      await PushNotificationService.enqueuePushNotification({
        to: candidate.pushToken,
        title,
        body,
        // The profile tab is where the plan is managed.
        data: { url: "profile", kind: "trial_reminder" },
        userId: candidate.userId,
        pushKind: "trial_reminder",
      });
    } catch (error) {
      // The claim says "sent", and nothing was. Give it back so the next run
      // (the trial stays in the window for a day) tries again, then let the
      // caller count the failure.
      await releaseTrialReminder(candidate.eventId, now);
      throw error;
    }

    return "sent";
  }
}
