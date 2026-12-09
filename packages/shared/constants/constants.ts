export const FREE_DAILY_SWIPE_LIMIT = 10;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/**
 * The cap on a report's optional free text. Shared so the box the person types
 * into and the schema that accepts it cannot drift apart.
 */
export const REPORT_DETAILS_MAX_LENGTH = 500;

/**
 * The radii, in kilometers, the deck widens through when a person's own radius
 * comes back short. The server walks them in order and the app picks the next
 * one up for its "show dogs up to X km" button, so both read the same list.
 */
export const DECK_RADIUS_STEPS_KM = [25, 50, 100, 300] as const;
