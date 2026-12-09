import { format } from "date-fns/format";
import { enUS } from "date-fns/locale/en-US";
import { ptBR } from "date-fns/locale/pt-BR";

import { UserPlan } from "@/services/payments";

type PlanStatusInput = {
  userPlan?: UserPlan;
  /** RevenueCat's `periodType`: NORMAL, INTRO, TRIAL or PREPAID. */
  periodType?: string;
  willRenew?: boolean;
  expirationDate?: string | null;
};

export type PlanStatus =
  | { kind: "free" }
  | { kind: "premium" }
  | { kind: "renews" | "ends" | "trialEnds"; date: string };

/** The statuses that come with a date to show ("renews", "ends", "trialEnds"). */
export const hasDate = (
  status: PlanStatus,
): status is Extract<PlanStatus, { date: string }> => "date" in status;

export const getDateFnsLocale = (language: string | undefined): typeof enUS =>
  language?.toLowerCase().startsWith("pt") ? ptBR : enUS;

/** A date the user's language writes naturally: "Dec 9, 2026" / "9 de dez. de 2026". */
export const formatPlanDate = (
  expirationDate: string,
  language: string | undefined,
) => {
  const date = new Date(expirationDate);

  if (Number.isNaN(date.getTime())) return null;

  return format(date, "PP", { locale: getDateFnsLocale(language) });
};

/**
 * What the Profile plan row says about the subscription.
 *
 * A trial is "ends" whether or not it will renew, because the question the
 * user has is when they start paying. A paid period is "renews" only while
 * `willRenew` holds: a cancelled one and an active one used to both read
 * "Until", which is how a surprise renewal looked like a scam.
 */
export const getPlanStatus = (
  { userPlan, periodType, willRenew, expirationDate }: PlanStatusInput,
  language: string | undefined,
): PlanStatus => {
  if (userPlan !== UserPlan.Premium) return { kind: "free" };

  const date = expirationDate ? formatPlanDate(expirationDate, language) : null;

  if (!date) return { kind: "premium" };

  if (periodType === "TRIAL") return { kind: "trialEnds", date };

  return { kind: willRenew ? "renews" : "ends", date };
};
