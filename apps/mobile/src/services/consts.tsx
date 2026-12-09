import i18n from "@/i18n";

// Built on demand: a module-level `i18n.t` runs once at import, before the
// language is settled, and the pickers keep that language for the whole session.
export const getSizes = () => [
  { id: "EXTRASMALL", name: i18n.t("sizes.extraSmall") },
  { id: "SMALL", name: i18n.t("sizes.small") },
  { id: "MEDIUM", name: i18n.t("sizes.medium") },
  { id: "LARGE", name: i18n.t("sizes.large") },
  { id: "GIANT", name: i18n.t("sizes.giant") },
];

export const getColors = () => [
  { id: "BLACK", name: i18n.t("colors.black") },
  { id: "WHITE", name: i18n.t("colors.white") },
  { id: "BROWN", name: i18n.t("colors.brown") },
  { id: "TRICOLOR", name: i18n.t("colors.tricolor") },
  { id: "ALBINO", name: i18n.t("colors.albino") },
  { id: "GOLDEN", name: i18n.t("colors.golden") },
];
