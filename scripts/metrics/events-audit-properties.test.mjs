import assert from "node:assert/strict";
import { test } from "node:test";

import { countPropertyKeys } from "./events-audit-properties.mjs";
import { MAX_ROWS } from "./events-audit-queries.mjs";

test("counts object and JSON payload keys, including null and prototype names", () => {
  assert.deepEqual(
    countPropertyKeys([
      { event: "Swipe", properties: { dog_id: "one", source: null } },
      { event: "Swipe", properties: '{"dog_id":"two","__proto__":null}' },
      { event: "Paywall Viewed", properties: { trigger: "like_limit" } },
      { event: "Swipe", properties: {} },
    ]),
    [
      { event: "Swipe", key: "dog_id", total: 2 },
      { event: "Swipe", key: "source", total: 1 },
      { event: "Swipe", key: "__proto__", total: 1 },
      { event: "Paywall Viewed", key: "trigger", total: 1 },
    ],
  );
  assert.deepEqual(countPropertyKeys([]), []);
});

test("rejects malformed payloads instead of reporting their keys as missing", () => {
  for (const properties of [
    null,
    undefined,
    [],
    1,
    "{bad json",
    "null",
    "[]",
  ]) {
    assert.throws(() => countPropertyKeys([{ event: "Swipe", properties }]));
  }
});

test("accepts a complete boundary page and refuses the overflow sentinel", () => {
  const rows = Array.from({ length: MAX_ROWS }, () => ({
    event: "Swipe",
    properties: { source: null },
  }));
  assert.deepEqual(countPropertyKeys(rows), [
    { event: "Swipe", key: "source", total: MAX_ROWS },
  ]);
  assert.throws(
    () => countPropertyKeys([...rows, rows[0]]),
    /Refusing a truncated property audit/,
  );
});
