import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseTimestamp } from "./timestamps.mjs";

describe("parseTimestamp", () => {
  it("reads a bare ClickHouse stamp as UTC, whatever the machine zone is", () => {
    const date = parseTimestamp("2026-09-02 06:45:00");
    assert.equal(date?.toISOString(), "2026-09-02T06:45:00.000Z");
  });

  it("keeps an explicit zone instead of forcing UTC", () => {
    const date = parseTimestamp("2026-09-02 06:45:00+02:00");
    assert.equal(date?.toISOString(), "2026-09-02T04:45:00.000Z");
  });

  it("passes a Date through, and reads an invalid one as nothing", () => {
    const date = parseTimestamp(new Date("2026-01-01T00:00:00.000Z"));
    assert.equal(date?.toISOString(), "2026-01-01T00:00:00.000Z");
    assert.equal(parseTimestamp(new Date("oops")), null);
  });

  it("reads text that is not a date as nothing", () => {
    assert.equal(parseTimestamp("not a date"), null);
  });
});
