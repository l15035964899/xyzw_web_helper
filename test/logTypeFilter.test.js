import assert from "node:assert/strict";
import test from "node:test";
import {
  LOG_TYPE_FILTER_OPTIONS,
  matchesLogType,
  normalizeLogType,
} from "../src/utils/logTypeFilter.js";

test("log type filters expose the requested all, info, warn and error options", () => {
  assert.deepEqual(LOG_TYPE_FILTER_OPTIONS, [
    { label: "all", value: "all" },
    { label: "info", value: "info" },
    { label: "warn", value: "warn" },
    { label: "error", value: "error" },
  ]);
});

test("success logs remain visible under info while warning aliases stay under warn", () => {
  assert.equal(normalizeLogType("success"), "info");
  assert.equal(normalizeLogType("warning"), "warn");
  assert.equal(matchesLogType("success", "info"), true);
  assert.equal(matchesLogType("warning", "warn"), true);
  assert.equal(matchesLogType("warn", "error"), false);
  assert.equal(matchesLogType("error", "all"), true);
});
