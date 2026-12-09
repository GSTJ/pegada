import { initI18n } from "@pegada/shared/i18n/i18n";
import { createInstance } from "i18next";

import { formatWaitLabel } from "./format-wait";

const translatorFor = async (lng: "en" | "pt-BR") => {
  const i18n = createInstance();
  await initI18n(i18n);
  await i18n.changeLanguage(lng);

  return i18n.t.bind(i18n) as (
    key: string,
    options?: Record<string, unknown>,
  ) => string;
};

describe("formatWaitLabel", () => {
  it("spells hours and minutes with units in English", async () => {
    const t = await translatorFor("en");

    expect(formatWaitLabel("05:12", t)).toBe("5h 12m");
    expect(formatWaitLabel("23:00", t)).toBe("23h 0m");
  });

  it("spells them the Portuguese way", async () => {
    const t = await translatorFor("pt-BR");

    expect(formatWaitLabel("05:12", t)).toBe("5h 12min");
  });

  it("drops the hours once there are none", async () => {
    const en = await translatorFor("en");
    const pt = await translatorFor("pt-BR");

    expect(formatWaitLabel("00:59", en)).toBe("59m");
    expect(formatWaitLabel("00:59", pt)).toBe("59min");
  });
});
