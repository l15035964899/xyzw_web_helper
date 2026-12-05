import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { getAccountReservedDelay } from "../render-backend/lib/accountReservedTime.js";

function at(value) {
  return new Date(`${value}+08:00`);
}

test("Saturday salt-field reservation defers tasks from 20:00 until 21:00", () => {
  assert.equal(
    getAccountReservedDelay(at("2026-12-05T19:59:59.999")).delayMs,
    0,
  );
  const start = getAccountReservedDelay(at("2026-12-05T20:00:00.000"));
  assert.equal(start.delayMs, 60 * 60 * 1000);
  assert.equal(start.label, "周六盐场");
  assert.equal(
    start.resumeAt.toISOString(),
    at("2026-12-05T21:00:00.000").toISOString(),
  );
  assert.equal(
    getAccountReservedDelay(at("2026-12-05T20:59:59.999")).delayMs,
    1,
  );
  assert.equal(
    getAccountReservedDelay(at("2026-12-05T21:00:00.000")).delayMs,
    0,
  );
});

test("Sunday peach-garden reservation defers tasks from 20:00 until 20:30", () => {
  const start = getAccountReservedDelay(at("2026-12-06T20:00:00.000"));
  assert.equal(start.delayMs, 30 * 60 * 1000);
  assert.equal(start.label, "周日蟠桃");
  assert.equal(
    start.resumeAt.toISOString(),
    at("2026-12-06T20:30:00.000").toISOString(),
  );
  assert.equal(
    getAccountReservedDelay(at("2026-12-06T20:29:59.999")).delayMs,
    1,
  );
  assert.equal(
    getAccountReservedDelay(at("2026-12-06T20:30:00.000")).delayMs,
    0,
  );
  assert.equal(
    getAccountReservedDelay(at("2026-12-07T20:00:00.000")).delayMs,
    0,
  );
});

test("all automatic task sources pass through the reservation gate", async () => {
  const server = await readFile(
    new URL("../render-backend/server.js", import.meta.url),
    "utf8",
  );
  for (const source of [
    "nas",
    "nas-cron",
    "nas-scheduler",
    "nas-retry",
    "nas-cross-week-resume",
  ]) {
    assert.match(server, new RegExp(`"${source.replaceAll("-", "\\-")}"`));
  }
  assert.match(server, /waitForAccountReservedWindow\(task, source\)/);
  assert.match(server, /ACCOUNT_RESERVED_AUTO_SOURCES\.has\(source\)/);
  assert.doesNotMatch(
    server,
    /ACCOUNT_RESERVED_AUTO_SOURCES[\s\S]{0,200}nas-manual/,
  );
});
