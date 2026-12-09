import prisma from "@pegada/database";
import { Language } from "@pegada/shared/i18n/types/types";

import { sendError } from "../errors/errors";
import { resolveRecipientLanguage } from "../shared/recipient-language";
import { PushNotificationService } from "./push-notification-service";
import { TranslationService } from "./translation-service";

/**
 * The reminder goes out when the trial has between 36 and 60 hours left, which
 * is "day 5 of a 7 day trial" with a day of slack on either side. The slack is
 * the point: the cron runs every 6 hours, so a trial is inside the window for
 * four runs, and one missed or failed invocation does not cost anybody their
 * reminder. The claim below is what stops those four runs sending four pushes.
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

/** The event types that decide whether a trial is still going to convert. */
const LIFECYCLE_TYPES = [
  "INITIAL_PURCHASE",
  "CANCELLATION",
  "UNCANCELLATION",
  "EXPIRATION",
] as const;

export type TrialReminderCandidate = {
  /** `SubscriptionEvent.id` of the trial's INITIAL_PURCHASE. */
  eventId: string;
  userId: string;
  pushToken: string;
  language: string | null;
  country: string | null;
  store: string | null;
  productId: string | null;
  currency: string | null;
  expirationAt: Date;
};

export type TrialReminderRunSummary = {
  candidates: number;
  sent: number;
  alreadySent: number;
  failed: number;
};

const hasBeenReminded = (raw: unknown) =>
  typeof raw === "object" &&
  raw !== null &&
  !Array.isArray(raw) &&
  SENT_KEY in raw;

/**
 * Trials that are about to turn into a charge and have not been told so yet.
 *
 * "About to" means the trial's INITIAL_PURCHASE is the user's latest one, its
 * period type is TRIAL, it expires inside the reminder window, and nothing
 * after it says the user will not be charged. Cancelling during a trial sends a
 * CANCELLATION and the entitlement runs to the end, so a cancelled trial is
 * exactly the person who must not be reminded; an UNCANCELLATION turns them
 * back into a charge, so the latest of the three lifecycle events decides.
 *
 * Idle until the store has a trial: with no TRIAL events there is nothing to
 * select, so shipping this ahead of the offer sends nothing.
 */
export const selectTrialReminderCandidates = async (
  now: Date,
): Promise<TrialReminderCandidate[]> => {
  const trials = await prisma.subscriptionEvent.findMany({
    where: {
      type: "INITIAL_PURCHASE",
      periodType: "TRIAL",
      userId: { not: null },
      expirationAt: {
        gte: new Date(now.getTime() + TRIAL_REMINDER_MIN_HOURS * HOUR_MS),
        lt: new Date(now.getTime() + TRIAL_REMINDER_MAX_HOURS * HOUR_MS),
      },
      // An empty string is how a dead token is stored, see
      // `UserService.blacklistPushToken`.
      user: {
        deletedAt: null,
        pushToken: { not: null },
        NOT: { pushToken: "" },
      },
    },
    select: {
      id: true,
      userId: true,
      store: true,
      productId: true,
      currency: true,
      expirationAt: true,
      createdAt: true,
      raw: true,
      user: { select: { pushToken: true, language: true, country: true } },
    },
    orderBy: { expirationAt: "asc" },
    take: MAX_TRIAL_REMINDERS_PER_RUN,
  });

  const unsent = trials.filter((trial) => !hasBeenReminded(trial.raw));
  if (unsent.length === 0) return [];

  const afterwards = await prisma.subscriptionEvent.findMany({
    where: {
      userId: { in: unsent.map(({ userId }) => userId as string) },
      type: { in: [...LIFECYCLE_TYPES] },
    },
    select: { id: true, userId: true, type: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });

  return unsent.flatMap((trial) => {
    const later = afterwards.filter(
      (event) =>
        event.userId === trial.userId &&
        event.id !== trial.id &&
        event.createdAt > trial.createdAt,
    );

    // A newer purchase supersedes this trial, whatever it was.
    if (later.some((event) => event.type === "INITIAL_PURCHASE")) return [];

    // The latest of cancel, uncancel and expire is the one that decides. The
    // purchase check above already ruled out the fourth lifecycle type, so the
    // list is in order and the last entry wins.
    const outcome = later.at(-1);
    if (outcome?.type === "CANCELLATION" || outcome?.type === "EXPIRATION") {
      return [];
    }

    if (!trial.userId || !trial.user?.pushToken || !trial.expirationAt) {
      return [];
    }

    return [
      {
        eventId: trial.id,
        userId: trial.userId,
        pushToken: trial.user.pushToken,
        language: trial.user.language,
        country: trial.user.country,
        store: trial.store,
        productId: trial.productId,
        currency: trial.currency,
        expirationAt: trial.expirationAt,
      },
    ];
  });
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
 * What the subscriber will be charged when the trial ends.
 *
 * The trial's own event cannot answer: RevenueCat reports `price` as 0 for a
 * free trial. The price that follows is the one other subscribers of the same
 * product paid in the same currency, read from our own event log. Production
 * only, and the non-introductory period, so a discount or a sandbox price never
 * ends up in a message about money. Null when there is no such event yet, and
 * the copy then says "charged" without a number instead of guessing one.
 */
export const findPostTrialPrice = async ({
  productId,
  currency,
}: Pick<TrialReminderCandidate, "productId" | "currency">) => {
  if (!productId || !currency) return null;

  const event = await prisma.subscriptionEvent.findFirst({
    where: {
      productId,
      currency,
      environment: "PRODUCTION",
      type: { in: ["INITIAL_PURCHASE", "RENEWAL"] },
      periodType: "NORMAL",
      price: { gt: 0 },
    },
    orderBy: { purchasedAt: "desc" },
    select: { price: true },
  });

  return event?.price ?? null;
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
  | "server:notification.trialReminder.bodyPlayNoPrice";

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
  price: number | null;
}) => {
  // No sender here, so someone with no language and no country on file is read
  // as pt-BR, the same reading every cron-driven push takes.
  const lng = resolveRecipientLanguage(candidate, Language.PtBr);

  const formatted =
    price !== null && candidate.currency
      ? formatPrice(price, candidate.currency, lng)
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

    await PushNotificationService.enqueuePushNotification({
      to: candidate.pushToken,
      title,
      body,
      // The profile tab is where the plan is managed.
      data: { url: "profile", kind: "trial_reminder" },
      userId: candidate.userId,
      pushKind: "trial_reminder",
    });

    return "sent";
  }
}
