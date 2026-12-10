import { Language } from "@pegada/shared/i18n/types/types";

import { resolveRecipientLanguage } from "./recipient-language";

describe("resolveRecipientLanguage", () => {
  it("prefers the recipient's own language over the sender's", () => {
    expect(resolveRecipientLanguage({ language: "en-US" }, Language.PtBr)).toBe(
      Language.EnUs,
    );
    expect(resolveRecipientLanguage({ language: "pt-BR" }, Language.EnUs)).toBe(
      Language.PtBr,
    );
  });

  it("prefers the recipient's language over their country", () => {
    expect(
      resolveRecipientLanguage({ language: "en-US", country: "Brazil" }),
    ).toBe(Language.EnUs);
  });

  it("reads Brazil as pt-BR when no language was synced yet", () => {
    expect(
      resolveRecipientLanguage({ language: null, country: "Brasil" }),
    ).toBe(Language.PtBr);
    expect(resolveRecipientLanguage({ country: "BR" }, Language.EnUs)).toBe(
      Language.PtBr,
    );
  });

  it("does not read the English spelling of Brazil as Portuguese", () => {
    expect(
      resolveRecipientLanguage({ language: null, country: "Brazil" }, "en-US"),
    ).toBe(Language.EnUs);
  });

  it("falls back to the sender's language for an unknown recipient", () => {
    expect(
      resolveRecipientLanguage({ language: null, country: null }, "pt-BR"),
    ).toBe(Language.PtBr);
    expect(
      resolveRecipientLanguage({ country: "United States" }, "en-US"),
    ).toBe(Language.EnUs);
  });

  it("ignores a sender header it cannot serve", () => {
    expect(resolveRecipientLanguage({}, "fr-FR")).toBe(Language.Default);
    expect(resolveRecipientLanguage({}, undefined)).toBe(Language.Default);
  });

  it("ignores a stored language it cannot serve", () => {
    expect(resolveRecipientLanguage({ language: "xx" }, "pt-BR")).toBe(
      Language.PtBr,
    );
  });
});
