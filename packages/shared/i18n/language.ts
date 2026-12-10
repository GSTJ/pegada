import { Language } from "./types/types";

const SUPPORTED_LANGUAGES: readonly Language[] = [Language.EnUs, Language.PtBr];

/** The primary subtag each supported language answers to ("pt" -> pt-BR). */
const BY_PRIMARY_SUBTAG: Record<string, Language> = {
  en: Language.EnUs,
  pt: Language.PtBr,
};

/**
 * Maps whatever a device or a header says ("pt", "pt-PT", "en_GB", "PT-br")
 * onto a language the app has copy for, or undefined when it has none.
 *
 * The undefined is deliberate. Callers decide what an unknown tag means (the
 * server falls through to the next best guess, the app falls back to the
 * default), and a silent default here would hide the difference between "we
 * were told en-US" and "we were told something we cannot serve".
 */
export const toSupportedLanguage = (
  tag: string | null | undefined,
): Language | undefined => {
  if (!tag) return undefined;

  const normalized = tag.trim().replaceAll("_", "-").toLowerCase();

  const exact = SUPPORTED_LANGUAGES.find(
    (language) => language.toLowerCase() === normalized,
  );
  if (exact) return exact;

  return BY_PRIMARY_SUBTAG[normalized.split("-")[0] ?? ""];
};

/**
 * The geocoder stores the country as display text in the phone's language, so
 * Brazil shows up as "Brasil" on a Portuguese phone or as the bare ISO code.
 * "Brazil" is left out on purpose: that spelling comes from an English phone,
 * and its owner most likely reads English. The backfill migration matches the
 * same two spellings.
 */
const BRAZIL_SPELLINGS = new Set(["br", "brasil"]);

export const isBrazil = (country: string | null | undefined) =>
  typeof country === "string" &&
  BRAZIL_SPELLINGS.has(country.trim().toLowerCase());
