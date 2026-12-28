import { initI18n } from "@pegada/shared/i18n/i18n";
import { createInstance, type TFunction } from "i18next";

import { getLikesTabLabel } from "./likes-tab-label";

jest.mock<Record<string, unknown>>("@/contexts/trpc-provider", () => ({
  api: {},
}));

const translatorFor = async (lng: "en" | "pt-BR") => {
  const i18n = createInstance();
  await initI18n(i18n);
  await i18n.changeLanguage(lng);

  return i18n.t.bind(i18n) as TFunction;
};

test("reads the number out loud while it is exact", async () => {
  const t = await translatorFor("en");

  expect(getLikesTabLabel(0, t)).toBe("Likes");
  expect(getLikesTabLabel(1, t)).toBe("Likes, 1 new");
  expect(getLikesTabLabel(99, t)).toBe("Likes, 99 new");
});

test("does not read the cap as if it were the number of likes", async () => {
  const en = await translatorFor("en");
  const pt = await translatorFor("pt-BR");

  expect(getLikesTabLabel(100, en)).toBe("Likes, more than 99 new");
  expect(getLikesTabLabel(100, pt)).toBe("Curtidas, mais de 99 novas");
});
