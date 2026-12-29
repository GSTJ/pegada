import { initI18n } from "@pegada/shared/i18n/i18n";
import { createInstance, type TFunction } from "i18next";

import { formatWaitLabel } from "./format-wait";

const translatorFor = async (lng: "en" | "pt-BR") => {
  const i18n = createInstance();
  await initI18n(i18n);
  await i18n.changeLanguage(lng);

  return i18n.t.bind(i18n) as TFunction;
};

describe("formatWaitLabel", () => {
  it("spells them the Portuguese way", async () => {
    const t = await translatorFor("pt-BR");

    expect(formatWaitLabel("05:12", t)).toBe("5h 12min");
  });
});
