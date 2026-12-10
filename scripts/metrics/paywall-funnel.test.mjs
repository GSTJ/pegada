import assert from "node:assert/strict";
import { test } from "node:test";

import { paywallFunnelTable } from "./report.mjs";

const rows = (entries) =>
  entries.map(([bucket, period, total]) => ({ bucket, period, total }));

test("the paywall funnel joins viewed, started, succeeded and dismissed per trigger", () => {
  const table = paywallFunnelTable({
    paywall_dismissed_trigger: rows([["like_limit", "current", 90]]),
    paywall_trigger: rows([
      ["like_limit", "current", 180],
      ["like_limit", "previous", 150],
      ["profile_plan", "current", 90],
    ]),
    upgrade_started_trigger: rows([
      ["like_limit", "current", 40],
      ["profile_plan", "current", 9],
    ]),
    upgrade_success_trigger: rows([["like_limit", "current", 10]]),
  });

  // 40/180 started, 10/180 converted, 90/180 dismissed. Only the last 7 days.
  assert.match(
    table,
    /\| like_limit \| 180 \| 40 \| 10 \| 90 \| 22\.2% \| 5\.6% \| 50\.0% \|/,
  );
  assert.match(
    table,
    /\| profile_plan \| 90 \| 9 \| 0 \| 0 \| 10\.0% \| 0\.0% \| 0\.0% \|/,
  );
  assert.ok(
    table.indexOf("| like_limit |") < table.indexOf("| profile_plan |"),
  );
});

test("a trigger with no views says - instead of dividing by zero", () => {
  const table = paywallFunnelTable({
    upgrade_started_trigger: rows([["likes_you", "current", 3]]),
  });

  assert.match(table, /\| likes_you \| 0 \| 3 \| 0 \| 0 \| - \| - \| - \|/);
});

test("an empty window says so instead of printing an empty table", () => {
  assert.match(paywallFunnelTable({}), /No paywall events/);
  assert.match(
    paywallFunnelTable({
      paywall_trigger: rows([["like_limit", "previous", 12]]),
    }),
    /No paywall events/,
  );
});
