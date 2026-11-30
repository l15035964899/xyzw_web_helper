import assert from "node:assert/strict";
import test from "node:test";
import {
  extractLastLoginTimestamp,
  generateRandomSeed,
} from "../render-backend/lib/randomSeed.js";

test("random seed matches the browser client calculation", () => {
  assert.equal(generateRandomSeed(1700000000), 2922172026);
  assert.equal(generateRandomSeed(null), 0);
});

test("last login timestamp supports Map and object statistics payloads", () => {
  assert.equal(
    extractLastLoginTimestamp({
      role: {
        statistics: new Map([["last:login:time", "1700000000"]]),
      },
    }),
    1700000000,
  );
  assert.equal(
    extractLastLoginTimestamp({
      role: { statisticsTime: { last_login_time: 1700000001 } },
    }),
    1700000001,
  );
  assert.equal(extractLastLoginTimestamp({ role: {} }), null);
});
