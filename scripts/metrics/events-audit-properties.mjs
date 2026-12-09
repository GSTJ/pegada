import { MAX_ROWS } from "./events-audit-queries.mjs";

/** Count key presence, including null values, without exposing payload values. */
export function countPropertyKeys(rows) {
  if (rows.length > MAX_ROWS) {
    throw new Error(
      `Funnel payloads exceed ${MAX_ROWS} rows. Refusing a truncated property audit.`,
    );
  }

  const counts = new Map();
  for (const row of rows) {
    const properties =
      typeof row.properties === "string"
        ? JSON.parse(row.properties)
        : row.properties;
    if (
      !properties ||
      typeof properties !== "object" ||
      Array.isArray(properties)
    ) {
      throw new Error(
        "PostHog returned a funnel payload without a property object.",
      );
    }
    if (!counts.has(row.event)) counts.set(row.event, new Map());
    const keys = counts.get(row.event);
    for (const key of Object.keys(properties)) {
      keys.set(key, (keys.get(key) ?? 0) + 1);
    }
  }

  return [...counts].flatMap(([event, keys]) =>
    [...keys].map(([key, total]) => ({ event, key, total })),
  );
}
