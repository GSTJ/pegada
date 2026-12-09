import { isBrazil, toSupportedLanguage } from "@pegada/shared/i18n/language";
import { Language } from "@pegada/shared/i18n/types/types";

describe("toSupportedLanguage", () => {
  it.each([
    ["pt-BR", Language.PtBr],
    ["PT-br", Language.PtBr],
    ["pt_BR", Language.PtBr],
    ["pt", Language.PtBr],
    ["pt-PT", Language.PtBr],
    ["en-US", Language.EnUs],
    ["en", Language.EnUs],
    ["en-GB", Language.EnUs],
    [" en-US ", Language.EnUs],
  ])("maps %s to %s", (tag, expected) => {
    expect(toSupportedLanguage(tag)).toBe(expected);
  });

  it.each([["es-MX"], ["fr"], [""], [null], [undefined], ["not a language"]])(
    "returns undefined for %p",
    (tag) => {
      expect(toSupportedLanguage(tag)).toBeUndefined();
    },
  );
});

describe("isBrazil", () => {
  it.each(["BR", "br", "Brazil", "brasil", " Brasil "])("accepts %s", (value) => {
    expect(isBrazil(value)).toBe(true);
  });

  it.each(["United States", "Portugal", "", null, undefined])(
    "rejects %p",
    (value) => {
      expect(isBrazil(value)).toBe(false);
    },
  );
});
