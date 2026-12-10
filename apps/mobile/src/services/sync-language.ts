import { toSupportedLanguage } from "@pegada/shared/i18n/language";
import { Language } from "@pegada/shared/i18n/types/types";

/**
 * What the server should write our pushes in.
 *
 * The device can report a locale the app has no copy for ("es-MX"), and i18next
 * then shows the default language. The server only accepts languages we have
 * copy for, and the honest answer for "what does this person read" is what the
 * UI actually shows, so an unsupported tag becomes the default rather than
 * being sent and rejected.
 */
export const languageForServer = (tag: string | null | undefined): Language =>
  toSupportedLanguage(tag) ?? Language.Default;

/**
 * Tells the server which language the app is in, once per distinct value.
 *
 * Called on mount and on every language change, so the same value arrives
 * repeatedly (re-mounts, a picker that re-selects the current row). A failed
 * send is forgotten so the next call retries instead of the server staying
 * stale until the language changes again.
 */
export const createLanguageSync = ({
  send,
  onError,
}: {
  send: (language: Language) => Promise<unknown> | undefined;
  onError: (error: unknown) => void;
}) => {
  let lastSent: Language | undefined;

  return (tag: string | null | undefined) => {
    const language = languageForServer(tag);
    if (language === lastSent) return;

    lastSent = language;

    // An async wrapper rather than calling `send` bare, so one that throws
    // before returning a promise is reported instead of escaping the effect.
    const attempt = async () => {
      await send(language);
    };

    attempt().catch((error: unknown) => {
      if (lastSent === language) lastSent = undefined;
      onError(error);
    });
  };
};
