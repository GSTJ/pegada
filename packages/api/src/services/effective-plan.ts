import { PlanType } from "@prisma/client";

/**
 * How long past `premiumUntil` a PREMIUM row is still trusted. The store keeps
 * access through billing retries and grace periods, and the webhook that says
 * so can be late, so the buffer is generous on purpose: wrongly locking out a
 * payer costs far more than leaving a lapsed one in for a few extra days.
 */
export const PREMIUM_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * The paid-through date stored for a grant that never ends (a lifetime
 * product, or a promotional entitlement with no expiry).
 *
 * A far-future date instead of `null` because `null` already means "no date on
 * file" for legacy rows, and an EXPIRATION guard cannot tell that apart from a
 * lifetime grant. With a real date on the row, the paid-through comparison
 * protects a lifetime holder from a stray EXPIRATION without any special case.
 */
export const LIFETIME_PREMIUM_UNTIL = new Date("9999-12-31T23:59:59.999Z");

export const isLifetimePremiumUntil = (date: Date | null | undefined) =>
  date instanceof Date && date.getTime() >= LIFETIME_PREMIUM_UNTIL.getTime();

type PlanRow = { plan: PlanType; premiumUntil: Date | null };

/**
 * The plan to enforce right now.
 *
 * `plan` is written by the RevenueCat webhook, and a missed EXPIRATION would
 * leave a lapsed subscriber premium forever. `premiumUntil` is the store's own
 * paid-through date, so a PREMIUM row more than three days past it is read as
 * FREE. A null `premiumUntil` is trusted: legacy rows have no date, and "no
 * date" must never mean "no access". A lifetime grant carries
 * `LIFETIME_PREMIUM_UNTIL`, which is never past.
 *
 * Only ever reads a row as free. It does not write, so a webhook that was
 * merely late still repairs the row when it lands.
 */
export const getEffectivePlan = (
  user: PlanRow,
  now: Date = new Date(),
): PlanType => {
  if (user.plan !== PlanType.PREMIUM || !user.premiumUntil) return user.plan;
  if (isLifetimePremiumUntil(user.premiumUntil)) return user.plan;

  const lapsedFor = now.getTime() - user.premiumUntil.getTime();

  return lapsedFor > PREMIUM_GRACE_MS ? PlanType.FREE : user.plan;
};
