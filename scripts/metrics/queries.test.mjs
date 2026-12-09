import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  BREAKDOWNS,
  CITY_TABLE_ROWS,
  CRON_RUN_ROWS,
  CRON_SUPPRESSION_PROPERTIES,
  CITY_UNKNOWN_BUCKET,
  CLIENT_LIBS,
  COUNTED_EVENTS,
  DECK_TIERS,
  EVENTS,
  PUSH_RETURN_LIB,
  PUSH_RETURN_WINDOW_MINUTES,
  SERVER_EVENTS,
  STORE_BUILD_COVERAGE,
  buildActiveUsersByCityQuery,
  buildActiveUsersByVersionQuery,
  buildOtaUpdatesQuery,
  buildActiveUsersQuery,
  buildBreakdownQuery,
  buildDeckSupplyQuery,
  buildPushAttributedReturnsQuery,
  buildReengagementCronQuery,
  buildReengagementCronRunsQuery,
  buildTotalsQuery,
  buildWindows,
  quote,
} from "./queries.mjs";

const NOW = new Date("2026-09-02T12:00:00.000Z");

test("the windows are two adjacent seven day halves ending at now", () => {
  const windows = buildWindows(NOW);
  assert.equal(windows.currentEnd.toISOString(), "2026-09-02T12:00:00.000Z");
  assert.equal(windows.currentStart.toISOString(), "2026-08-26T12:00:00.000Z");
  assert.equal(windows.previousStart.toISOString(), "2026-08-19T12:00:00.000Z");
});

test("quote escapes what would otherwise end the literal early", () => {
  assert.equal(quote("Share Tapped"), "'Share Tapped'");
  assert.equal(quote("it's"), String.raw`'it\'s'`);
  assert.equal(quote(String.raw`back\slash`), String.raw`'back\\slash'`);
});

test("the active users query buckets by the current window start", () => {
  const query = buildActiveUsersQuery(buildWindows(NOW));
  assert.match(query, /count\(DISTINCT person_id\) AS people/);
  assert.match(
    query,
    /toDateTime\('2026-08-26 12:00:00', 'UTC'\), 'current', 'previous'/,
  );
  assert.match(
    query,
    /timestamp >= toDateTime\('2026-08-19 12:00:00', 'UTC'\)/,
  );
  assert.match(query, /timestamp < toDateTime\('2026-09-02 12:00:00', 'UTC'\)/);
  assert.match(query, /GROUP BY period/);
});

test("the active users query counts only events a person caused", () => {
  const query = buildActiveUsersQuery(buildWindows(NOW));
  assert.match(query, /properties\.\$lib IN \('posthog-react-native', 'web'\)/);
  for (const event of SERVER_EVENTS) {
    assert.ok(query.includes(quote(event)), `${event} is not excluded`);
  }
  assert.match(query, /event NOT IN \(/);
});

test("posthog-node never counts as a client library", () => {
  assert.equal(CLIENT_LIBS.includes("posthog-node"), false);
  assert.ok(CLIENT_LIBS.includes("posthog-react-native"));
  assert.ok(CLIENT_LIBS.includes("web"));
});

test("the events the API emits are all on the deny list", () => {
  for (const event of [
    "Deck Served",
    "Image Moderation Result",
    "Match Created",
    "Message Sent",
    "Push Receipt Result",
    "Push Ticket Result",
    "Reengagement Push Sent",
    "Reengagement Push Suppressed",
    "Signup Attributed",
    "Subscription Event",
  ]) {
    assert.ok(SERVER_EVENTS.includes(event), `${event} is not denied`);
  }
  assert.equal(SERVER_EVENTS.includes("Swipe"), false);
  assert.equal(SERVER_EVENTS.includes("Push Notification Opened"), false);
});

test("the version split counts distinct people per build, client events only", () => {
  const query = buildActiveUsersByVersionQuery(buildWindows(NOW));
  assert.match(
    query,
    /ifNull\(nullIf\(toString\(properties\.\$app_version\), ''\), 'unknown'\) AS bucket/,
  );
  assert.match(query, /count\(DISTINCT person_id\) AS people/);
  assert.match(query, /properties\.\$lib IN \('posthog-react-native', 'web'\)/);
  assert.match(query, /GROUP BY bucket, period/);
  assert.match(
    query,
    /toDateTime\('2026-08-26 12:00:00', 'UTC'\), 'current', 'previous'/,
  );
});

test("the city split prefers the city the person gave us over the IP guess", () => {
  const query = buildActiveUsersByCityQuery(buildWindows(NOW));
  assert.match(
    query,
    /coalesce\(nullIf\(nullIf\(toString\(person\.properties\.city\), ''\), 'null'\), nullIf\(toString\(properties\.\$geoip_city_name\), ''\), 'unknown'\) AS bucket/,
  );
  // The order is the whole point: an IP lookup never overrides a city the
  // person allowed the app to read off their device.
  assert.ok(
    query.indexOf("person.properties.city") < query.indexOf("$geoip_city_name"),
  );
});

test("the city split leaves the state out so one city stays one row", () => {
  const query = buildActiveUsersByCityQuery(buildWindows(NOW));
  assert.equal(query.includes("$geoip_subdivision_1_code"), false);
});

test("the city split counts distinct people over the same client events as the headline", () => {
  const windows = buildWindows(NOW);
  const query = buildActiveUsersByCityQuery(windows);
  const headline = buildActiveUsersQuery(windows);
  assert.match(query, /count\(DISTINCT person_id\) AS people/);
  assert.match(query, /properties\.\$lib IN \('posthog-react-native', 'web'\)/);
  for (const event of SERVER_EVENTS) {
    assert.ok(query.includes(quote(event)), `${event} is not excluded`);
  }
  assert.match(query, /GROUP BY bucket, period/);
  assert.match(
    query,
    /toDateTime\('2026-08-26 12:00:00', 'UTC'\), 'current', 'previous'/,
  );
  // Same window and same filter as the headline, so a city count can be read
  // as a share of it.
  assert.ok(
    headline.includes("timestamp >= toDateTime('2026-08-19 12:00:00', 'UTC')"),
  );
  assert.ok(
    query.includes("timestamp >= toDateTime('2026-08-19 12:00:00', 'UTC')"),
  );
});

test("the city split asks for every city and leaves the trimming to the report", () => {
  const query = buildActiveUsersByCityQuery(buildWindows(NOW));
  // A LIMIT here would drop the unknown bucket in any week it is small, and
  // that bucket is how the share of unplaced people is read.
  assert.equal(query.includes("LIMIT"), false);
  assert.equal(CITY_TABLE_ROWS, 10);
  assert.equal(CITY_UNKNOWN_BUCKET, "unknown");
});

test("the totals query still counts server events, which are volume not activity", () => {
  const query = buildTotalsQuery(buildWindows(NOW));
  assert.equal(query.includes("$lib"), false);
  assert.ok(query.includes(quote("Reengagement Push Sent")));
});

test("the totals query asks for every counted event once", () => {
  const query = buildTotalsQuery(buildWindows(NOW));
  for (const event of COUNTED_EVENTS) {
    assert.ok(query.includes(quote(event)), `missing ${event}`);
  }
  assert.match(query, /count\(\) AS total/);
  assert.match(query, /count\(DISTINCT person_id\) AS people/);
  assert.match(query, /GROUP BY event, period/);
});

test("the totals query restricts to the listed events", () => {
  const query = buildTotalsQuery(buildWindows(NOW), [
    EVENTS.SWIPE,
    EVENTS.NEW_MATCH,
  ]);
  assert.match(query, /AND event IN \('Swipe', 'New Match'\)/);
});

test("a breakdown collapses missing and empty property values into one bucket", () => {
  const query = buildBreakdownQuery(buildWindows(NOW), {
    event: EVENTS.FAKE_DOOR_TAPPED,
    id: "fake_door_feature",
    property: "feature",
  });
  assert.match(
    query,
    /ifNull\(nullIf\(toString\(properties\.feature\), ''\), 'unknown'\) AS bucket/,
  );
  assert.match(query, /AND event = 'Fake Door Tapped'/);
  assert.match(query, /GROUP BY bucket, period/);
});

test("every breakdown names an event the totals query also counts", () => {
  for (const breakdown of BREAKDOWNS) {
    assert.ok(
      COUNTED_EVENTS.includes(breakdown.event),
      `${breakdown.event} is not counted`,
    );
    assert.ok(breakdown.id && breakdown.property && breakdown.title);
  }
  const ids = BREAKDOWNS.map((breakdown) => breakdown.id);
  assert.equal(new Set(ids).size, ids.length);
});

const breakdownById = (id) =>
  BREAKDOWNS.find((breakdown) => breakdown.id === id);

test("the upgrade breakdowns say what was bought and whether it was real", () => {
  const pkg = breakdownById("upgrade_package");
  assert.equal(pkg.event, EVENTS.UPGRADE);
  assert.equal(pkg.property, "package");

  const source = breakdownById("upgrade_source");
  assert.equal(source.event, EVENTS.UPGRADE);
  assert.equal(source.property, "source");

  const sandbox = breakdownById("upgrade_sandbox");
  assert.equal(sandbox.event, EVENTS.UPGRADE);
  assert.equal(sandbox.property, "is_sandbox");

  const version = breakdownById("upgrade_app_version");
  assert.equal(version.event, EVENTS.UPGRADE);
  assert.equal(version.property, "$app_version");

  const query = buildBreakdownQuery(buildWindows(NOW), source);
  assert.match(query, /AND event = 'Upgrade'/);
  assert.match(
    query,
    /ifNull\(nullIf\(toString\(properties\.source\), ''\), 'unknown'\) AS bucket/,
  );

  // The app writes one of these two, so a third bucket means the vocabulary
  // moved and the table stopped separating revenue from a test grant.
  const cataloguePath = fileURLToPath(
    new URL("../../packages/shared/analytics/events.ts", import.meta.url),
  );
  const catalogue = readFileSync(cataloguePath, "utf8");
  for (const name of ["is_sandbox", "source"]) {
    assert.ok(
      catalogue.includes(name),
      `${name} is missing from the catalogue`,
    );
  }
  assert.match(catalogue, /source\?: "maestro_mock" \| "store";/);
});

test("the suppression breakdown reads why a nudge was withheld", () => {
  const suppressed = BREAKDOWNS.find(
    (breakdown) => breakdown.id === "push_suppressed_reason",
  );
  assert.equal(suppressed.event, EVENTS.REENGAGEMENT_PUSH_SUPPRESSED);
  assert.equal(suppressed.property, "reason");
  const query = buildBreakdownQuery(buildWindows(NOW), suppressed);
  assert.match(query, /AND event = 'Reengagement Push Suppressed'/);
  assert.match(
    query,
    /ifNull\(nullIf\(toString\(properties\.reason\), ''\), 'unknown'\) AS bucket/,
  );

  // The cron writes one of these five, so a sixth bucket means the vocabulary
  // moved and the table stopped being readable against the cadence.
  const cataloguePath = fileURLToPath(
    new URL("../../packages/shared/analytics/events.ts", import.meta.url),
  );
  const catalogue = readFileSync(cataloguePath, "utf8");
  for (const reason of [
    "cooldown",
    "dead_token",
    "gave_up",
    "monthly_cap",
    "window",
  ]) {
    assert.ok(
      catalogue.includes(`| "${reason}"`),
      `${reason} is no longer a suppression reason`,
    );
  }
});

test("the deck supply query sums the tiers and counts the short pages", () => {
  const query = buildDeckSupplyQuery(buildWindows(NOW));
  assert.match(query, /AND event = 'Deck Served'/);
  assert.match(query, /count\(\) AS pages/);
  assert.match(
    query,
    /sum\(toFloat64OrNull\(toString\(properties\.served\)\)\) AS served/,
  );
  for (const tier of DECK_TIERS) {
    assert.ok(
      query.includes(
        `sum(toFloat64OrNull(toString(properties.${tier.property}))) AS ${tier.property}`,
      ),
      `${tier.id} is not summed`,
    );
  }
  // Short is the same condition the API falls back on, so the share can be read
  // as how often the wider tiers had anything to do.
  assert.match(
    query,
    /countIf\(toFloat64OrNull\(toString\(properties\.served\)\) < toFloat64OrNull\(toString\(properties\.requested\)\)\) AS short_pages/,
  );
  assert.match(query, /GROUP BY period/);
  assert.match(
    query,
    /toDateTime\('2026-08-26 12:00:00', 'UTC'\), 'current', 'previous'/,
  );
});

test("the deck tiers name the property the Deck Served event really carries", () => {
  assert.deepEqual(
    DECK_TIERS.map((tier) => tier.id),
    ["primary", "beyond_radius", "same_gender", "recycled_pass"],
  );
  // The last tier is the one whose id and counter disagree, which is exactly
  // the pair a hand written query gets wrong.
  assert.equal(
    DECK_TIERS.find((tier) => tier.id === "recycled_pass").property,
    "recycled_count",
  );
  const cataloguePath = fileURLToPath(
    new URL("../../packages/shared/analytics/events.ts", import.meta.url),
  );
  const catalogue = readFileSync(cataloguePath, "utf8");
  for (const tier of DECK_TIERS) {
    assert.match(
      catalogue,
      new RegExp(`^\\s+${tier.property}: number;$`, "m"),
      `${tier.property} is not a Deck Served property`,
    );
  }
  for (const property of ["requested", "served"]) {
    assert.match(catalogue, new RegExp(`^\\s+${property}: number;$`, "m"));
  }
});

test("the pricing breakdowns ask the paywall and the subscription the right thing", () => {
  const byId = new Map(
    BREAKDOWNS.map((breakdown) => [breakdown.id, breakdown]),
  );

  const trigger = byId.get("paywall_trigger");
  assert.equal(trigger.event, EVENTS.PAYWALL_VIEWED);
  assert.equal(trigger.property, "trigger");

  const period = byId.get("subscription_period_type");
  assert.equal(period.event, EVENTS.SUBSCRIPTION_EVENT);
  assert.equal(period.property, "period_type");

  const reason = byId.get("subscription_cancel_reason");
  assert.equal(reason.event, EVENTS.SUBSCRIPTION_EVENT);
  assert.equal(reason.property, "cancel_reason");

  const windows = buildWindows(NOW);
  assert.match(
    buildBreakdownQuery(windows, trigger),
    /ifNull\(nullIf\(toString\(properties\.trigger\), ''\), 'unknown'\) AS bucket/,
  );
  assert.match(
    buildBreakdownQuery(windows, trigger),
    /AND event = 'Paywall Viewed'/,
  );
  // A subscription event that is not a cancel has no reason, so the null side
  // of this query is most of it and has to stay a bucket rather than vanish.
  assert.match(
    buildBreakdownQuery(windows, reason),
    /ifNull\(nullIf\(toString\(properties\.cancel_reason\), ''\), 'unknown'\) AS bucket/,
  );
  assert.match(
    buildBreakdownQuery(windows, period),
    /ifNull\(nullIf\(toString\(properties\.period_type\), ''\), 'unknown'\) AS bucket/,
  );
});

test("the product breakdown reads the property the server actually sends", () => {
  const product = BREAKDOWNS.find(
    (breakdown) => breakdown.id === "subscription_product",
  );
  assert.equal(product.event, EVENTS.SUBSCRIPTION_EVENT);
  assert.equal(product.property, "product_id");
  assert.match(
    buildBreakdownQuery(buildWindows(NOW), product),
    /ifNull\(nullIf\(toString\(properties\.product_id\), ''\), 'unknown'\) AS bucket/,
  );

  // The name has to match the shared catalogue, otherwise every bucket would
  // silently be `unknown`.
  const cataloguePath = fileURLToPath(
    new URL("../../packages/shared/analytics/events.ts", import.meta.url),
  );
  assert.match(readFileSync(cataloguePath, "utf8"), /^\s+product_id\?:/m);
});

test("every event name still exists in the shared analytics catalogue", () => {
  const cataloguePath = fileURLToPath(
    new URL("../../packages/shared/analytics/events.ts", import.meta.url),
  );
  const catalogue = readFileSync(cataloguePath, "utf8");
  const declared = new Set(
    [...catalogue.matchAll(/^\s{2}[A-Z0-9_]+:\s"([^"]+)",$/gm)].map(
      (match) => match[1],
    ),
  );
  assert.ok(declared.size > 20, "the catalogue parse found almost nothing");
  for (const event of [...COUNTED_EVENTS, ...SERVER_EVENTS]) {
    assert.ok(
      declared.has(event),
      `${event} is no longer in the analytics catalogue`,
    );
  }
});

const CURRENT = {
  end: new Date("2026-09-02T12:00:00.000Z"),
  start: new Date("2026-08-26T12:00:00.000Z"),
};

test("the push returns query pairs a send with what the person did after it", () => {
  const query = buildPushAttributedReturnsQuery(CURRENT);
  assert.match(query, /count\(DISTINCT push\.person_id\) AS people/);
  assert.match(query, /WHERE event = 'Reengagement Push Sent'/);
  assert.match(query, /properties\.\$lib = 'posthog-react-native'/);
  assert.match(query, /activity\.acted_at >= push\.sent_at/);
  assert.match(
    query,
    /activity\.acted_at < push\.sent_at \+ toIntervalMinute\(60\)/,
  );
});

test("the push returns query counts app events only, never the browser", () => {
  const query = buildPushAttributedReturnsQuery(CURRENT);
  assert.equal(PUSH_RETURN_LIB, "posthog-react-native");
  assert.equal(query.includes("'web'"), false);
});

test("the sends stay inside the window and the activity reaches past its end", () => {
  const query = buildPushAttributedReturnsQuery(CURRENT);
  assert.equal(PUSH_RETURN_WINDOW_MINUTES, 60);
  // The send side closes at the window end so nobody is counted twice.
  assert.match(query, /timestamp < toDateTime\('2026-09-02 12:00:00', 'UTC'\)/);
  // The activity side runs an extra hour so a send at 11:59 can still be credited.
  assert.match(query, /timestamp < toDateTime\('2026-09-02 13:00:00', 'UTC'\)/);
  assert.match(
    query,
    /timestamp >= toDateTime\('2026-08-26 12:00:00', 'UTC'\)/,
  );
});

test("the previous window asks about its own seven days", () => {
  const windows = buildWindows(NOW);
  const query = buildPushAttributedReturnsQuery({
    end: windows.currentStart,
    start: windows.previousStart,
  });
  assert.match(
    query,
    /timestamp >= toDateTime\('2026-08-19 12:00:00', 'UTC'\)/,
  );
  assert.match(query, /timestamp < toDateTime\('2026-08-26 13:00:00', 'UTC'\)/);
  assert.equal(query.includes("2026-09-02"), false);
});

test("the coverage list holds real event names and no server event", () => {
  const known = new Set(Object.values(EVENTS));
  for (const event of STORE_BUILD_COVERAGE.missingEvents) {
    assert.ok(known.has(event), `${event} is not an event the readout counts`);
    assert.equal(
      SERVER_EVENTS.includes(event),
      false,
      `${event} comes from the server, so the app build cannot be why it is zero`,
    );
  }
  assert.ok(STORE_BUILD_COVERAGE.missingEvents.length > 0);
});

// The over the air update publishes new JavaScript to the 1.6.2 runtime, so a
// name here is missing on the phones that have not fetched it and present on
// the ones that have. Listing an event the update never carried would excuse a
// zero that has nothing to do with the rollout.
test("the over the air list is a subset of the gap and carries the day it shipped", () => {
  for (const event of STORE_BUILD_COVERAGE.otaEvents) {
    assert.ok(
      STORE_BUILD_COVERAGE.missingEvents.includes(event),
      `${event} is not part of the coverage gap`,
    );
  }
  assert.ok(
    STORE_BUILD_COVERAGE.otaEvents.includes(EVENTS.PUSH_NOTIFICATION_OPENED),
  );
  assert.match(STORE_BUILD_COVERAGE.otaDate, /^\d{4}-\d{2}-\d{2}$/);
});

// Every name here has arrived from an `$app_version` of 1.6.2 in the events
// audit on issue #188. Excusing one of them in the coverage note would tell a
// reader that a row is zero for reach reasons when it is really zero because
// nobody did the thing.
test("the coverage list leaves out the events the store build does send", () => {
  for (const event of [
    EVENTS.CREATE_DOG_PROFILE,
    EVENTS.EMPTY_DECK_SHOWN,
    EVENTS.NEW_MATCH,
    EVENTS.PAYWALL_VIEWED,
    EVENTS.SWIPE,
    EVENTS.UPGRADE,
  ]) {
    assert.equal(STORE_BUILD_COVERAGE.missingEvents.includes(event), false);
  }
});

test("the update split counts distinct people per runtime and update prefix", () => {
  const query = buildOtaUpdatesQuery(buildWindows(NOW));
  assert.match(
    query,
    /ifNull\(nullIf\(toString\(properties\.runtime_version\), ''\), 'unknown'\) AS runtime_version/,
  );
  assert.match(
    query,
    /ifNull\(nullIf\(substring\(toString\(properties\.ota_update_id\), 1, 8\), ''\), 'unknown'\) AS update_id/,
  );
  assert.match(query, /count\(DISTINCT person_id\) AS people/);
  assert.match(query, /min\(timestamp\) AS first_seen/);
  assert.match(query, /GROUP BY runtime_version, update_id, launched_from/);
});

test("the update split separates a downloaded bundle from the embedded one", () => {
  const query = buildOtaUpdatesQuery(buildWindows(NOW));
  assert.match(
    query,
    /toString\(properties\.ota_is_embedded\) = 'true', 'embedded'/,
  );
  assert.match(
    query,
    /toString\(properties\.ota_is_embedded\) = 'false', 'downloaded'/,
  );
  // A device that reports nothing is not a device on the embedded bundle.
  assert.match(query, /'downloaded',\n\s+'unknown'\) AS launched_from/);
});

test("the update split reads one window and only the app", () => {
  const query = buildOtaUpdatesQuery(buildWindows(NOW));
  assert.match(
    query,
    /timestamp >= toDateTime\('2026-08-26 12:00:00', 'UTC'\)/,
  );
  assert.match(query, /timestamp < toDateTime\('2026-09-02 12:00:00', 'UTC'\)/);
  // No period column: this table describes right now, not a comparison.
  assert.equal(query.includes("'current', 'previous'"), false);
  assert.match(query, /properties\.\$lib = 'posthog-react-native'/);
  assert.equal(query.includes("'web'"), false);
  assert.match(query, /event NOT IN \('Deck Served'/);
});

test("the cron heartbeat reads the latest run and the window sums", () => {
  const query = buildReengagementCronQuery(buildWindows(NOW));
  assert.match(query, /AND event = 'Reengagement Cron Ran'/);
  assert.match(query, /count\(\) AS runs/);
  assert.match(query, /max\(timestamp\) AS last_run_at/);
  // The floor is a level, so the latest value is the only honest one to print.
  assert.match(
    query,
    /argMax\(toFloat64OrNull\(toString\(properties\.users_in_weekly_floor\)\), timestamp\) AS last_users_in_weekly_floor/,
  );
  assert.match(
    query,
    /argMax\(.+properties\.candidates.+\) AS last_candidates/,
  );
  assert.match(query, /argMax\(.+properties\.sent.+\) AS last_sent/);
  // Candidates and sends are flows, so they are summed over the same week.
  assert.match(
    query,
    /sum\(toFloat64OrNull\(toString\(properties\.candidates\)\)\) AS candidates/,
  );
  assert.match(
    query,
    /sum\(toFloat64OrNull\(toString\(properties\.sent\)\)\) AS sent/,
  );
});

test("a run that never carried the failed property is not read as failed", () => {
  const query = buildReengagementCronRunsQuery(buildWindows(NOW));
  // Absent has to read as false. Every heartbeat sent before the flag existed
  // has no property here, and reading those as failures would paint the whole
  // history red on the day this ships.
  assert.match(query, /toString\(properties\.failed\) = 'true' AS failed/);
});

test("the cron heartbeat adds up every suppression reason the event carries", () => {
  const query = buildReengagementCronQuery(buildWindows(NOW));
  assert.deepEqual(CRON_SUPPRESSION_PROPERTIES, [
    "suppressed_already_sent",
    "suppressed_cooldown",
    "suppressed_dead_token",
    "suppressed_gave_up",
    "suppressed_monthly_cap",
    "suppressed_window",
  ]);
  for (const property of CRON_SUPPRESSION_PROPERTIES) {
    assert.match(query, new RegExp(`properties\\.${property}`));
  }
  // A run that never carried one of them is a zero rather than a null that
  // would swallow the whole sum.
  assert.match(query, /ifNull\(toFloat64OrNull/);
});

test("the cron heartbeat reads one window and no comparison", () => {
  const query = buildReengagementCronQuery(buildWindows(NOW));
  assert.match(
    query,
    /timestamp >= toDateTime\('2026-08-26 12:00:00', 'UTC'\)/,
  );
  assert.match(query, /timestamp < toDateTime\('2026-09-02 12:00:00', 'UTC'\)/);
  assert.equal(query.includes("'current', 'previous'"), false);
  assert.equal(query.includes("GROUP BY"), false);
});

test("the per run table reads one row per run, newest first", () => {
  const query = buildReengagementCronRunsQuery(buildWindows(NOW));
  assert.match(query, /AND event = 'Reengagement Cron Ran'/);
  assert.match(query, /timestamp AS run_at/);
  assert.match(
    query,
    /toFloat64OrNull\(toString\(properties\.candidates\)\) AS candidates/,
  );
  assert.match(
    query,
    /toFloat64OrNull\(toString\(properties\.sent\)\) AS sent/,
  );
  assert.match(query, /ORDER BY run_at DESC/);
  assert.match(query, new RegExp(`LIMIT ${CRON_RUN_ROWS}`));
  assert.equal(CRON_RUN_ROWS, 24);
  // One row per run, so nothing is collapsed on the way out.
  assert.equal(query.includes("GROUP BY"), false);
  assert.equal(query.includes("argMax"), false);
});

test("the per run table carries every suppression reason and their total", () => {
  const query = buildReengagementCronRunsQuery(buildWindows(NOW));
  for (const property of CRON_SUPPRESSION_PROPERTIES) {
    assert.match(
      query,
      new RegExp(
        `ifNull\\(toFloat64OrNull\\(toString\\(properties\\.${property}\\)\\), 0\\) AS ${property}`,
      ),
    );
  }
  assert.match(query, /\) AS suppressed$/m);
});

test("the per run table reads the current window only", () => {
  const query = buildReengagementCronRunsQuery(buildWindows(NOW));
  assert.match(
    query,
    /timestamp >= toDateTime\('2026-08-26 12:00:00', 'UTC'\)/,
  );
  assert.match(query, /timestamp < toDateTime\('2026-09-02 12:00:00', 'UTC'\)/);
  assert.equal(query.includes("'current', 'previous'"), false);
});

test("a breakdown can count only one stage of an event", () => {
  const started = breakdownById("upgrade_started_trigger");
  assert.equal(started.event, EVENTS.UPGRADE);
  assert.equal(started.property, "trigger");

  const query = buildBreakdownQuery(buildWindows(NOW), started);
  assert.match(query, /AND event = 'Upgrade'/);
  assert.match(
    query,
    /AND ifNull\(toString\(properties\.type\), ''\) = 'start'/,
  );

  const success = buildBreakdownQuery(
    buildWindows(NOW),
    breakdownById("upgrade_success_trigger"),
  );
  assert.match(
    success,
    /AND ifNull\(toString\(properties\.type\), ''\) = 'success'/,
  );

  // A breakdown with no `where` stays exactly as it was.
  assert.doesNotMatch(
    buildBreakdownQuery(buildWindows(NOW), breakdownById("paywall_trigger")),
    /properties\.type/,
  );
});

test("the paywall funnel has a step for every stage and counts dismissals", () => {
  const dismissed = breakdownById("paywall_dismissed_trigger");
  assert.equal(dismissed.event, EVENTS.PAYWALL_DISMISSED);
  assert.equal(dismissed.property, "trigger");
  assert.ok(COUNTED_EVENTS.includes("Paywall Dismissed"));
});

test("a stage filter value is quoted, not interpolated", () => {
  const query = buildBreakdownQuery(buildWindows(NOW), {
    event: EVENTS.UPGRADE,
    id: "x",
    property: "trigger",
    title: "x",
    where: { property: "type", value: "o'brien" },
  });
  assert.match(query, /= 'o\\'brien'/);
});

test("the funnel counts distinct people for started and succeeded", () => {
  for (const id of ["upgrade_started_trigger", "upgrade_success_trigger"]) {
    const query = buildBreakdownQuery(buildWindows(NOW), breakdownById(id));
    assert.match(query, /count\(DISTINCT person_id\) AS total/);
    assert.doesNotMatch(query, /count\(\) AS total/);
  }

  // Plain breakdowns still count events.
  const plain = buildBreakdownQuery(
    buildWindows(NOW),
    breakdownById("paywall_trigger"),
  );
  assert.match(plain, /count\(\) AS total/);
});

test("the succeeded step leaves out sandbox and Maestro mock purchases", () => {
  const query = buildBreakdownQuery(
    buildWindows(NOW),
    breakdownById("upgrade_success_trigger"),
  );

  assert.match(
    query,
    /AND ifNull\(toString\(properties\.source\), ''\) = 'store'/,
  );
  assert.match(
    query,
    /AND ifNull\(toString\(properties\.is_sandbox\), ''\) != 'true'/,
  );

  // Started is a tap, not a purchase, so it carries no store or sandbox filter.
  const started = buildBreakdownQuery(
    buildWindows(NOW),
    breakdownById("upgrade_started_trigger"),
  );
  assert.doesNotMatch(started, /properties\.source/);
  assert.doesNotMatch(started, /properties\.is_sandbox/);
});

test("a differs-from condition is quoted too", () => {
  const query = buildBreakdownQuery(buildWindows(NOW), {
    event: EVENTS.UPGRADE,
    id: "x",
    property: "trigger",
    title: "x",
    where: [{ property: "source", value: "o'brien", not: true }],
  });
  assert.match(query, /!= 'o\\'brien'/);
});
