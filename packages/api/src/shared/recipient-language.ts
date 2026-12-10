import { isBrazil, toSupportedLanguage } from "@pegada/shared/i18n/language";
import { Language } from "@pegada/shared/i18n/types/types";

/** The two User columns a push needs to be written in someone's language. */
export type RecipientLanguageFacts = {
  language?: string | null;
  country?: string | null;
};

/**
 * The language a push to this user should be written in.
 *
 * Order matters:
 * 1. what the user told us (`User.language`, synced from the app);
 * 2. Brazil by country, for accounts that have not opened a build that syncs
 *    the language yet. The migration backfills the same rule, this covers the
 *    gap for users located after it ran;
 * 3. the language of whoever triggered the push, which is what every push used
 *    before this column existed, so an unknown recipient keeps the old
 *    behaviour instead of a new guess;
 * 4. the default.
 *
 * `fallback` is typed loosely because it comes straight off the sender's
 * Accept-Language header, which tRPC context casts rather than checks.
 */
export const resolveRecipientLanguage = (
  recipient: RecipientLanguageFacts,
  fallback?: string | null,
): Language =>
  toSupportedLanguage(recipient.language) ??
  (isBrazil(recipient.country) ? Language.PtBr : undefined) ??
  toSupportedLanguage(fallback) ??
  Language.Default;
