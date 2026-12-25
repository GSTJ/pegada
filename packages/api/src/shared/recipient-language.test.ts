import { Language } from "@pegada/shared/i18n/types/types";

import { resolveRecipientLanguage } from "./recipient-language";

describe("resolveRecipientLanguage", () => {
  it("reads Brazil as pt-BR when no language was synced yet", () => {
    expect(
      resolveRecipientLanguage({ language: null, country: "Brasil" }),
    ).toBe(Language.PtBr);
    expect(resolveRecipientLanguage({ country: "BR" }, Language.EnUs)).toBe(
      Language.PtBr,
    );
  });
});
