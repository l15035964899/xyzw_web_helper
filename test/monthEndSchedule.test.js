import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  getNextMonthEndCronRun,
  isMonthEndTopUpTask,
  isShanghaiMonthEnd,
  shouldSkipMonthEndTask,
} from "../render-backend/lib/monthEndSchedule.js";

const MONTH_END_TASKS = ["batchTopUpFish", "batchTopUpArena"];

test("Shanghai month-end detection handles 28, 29, 30 and 31 day months", () => {
  assert.equal(isShanghaiMonthEnd(new Date("2025-02-28T04:00:00.000Z")), true);
  assert.equal(isShanghaiMonthEnd(new Date("2025-02-27T04:00:00.000Z")), false);
  assert.equal(isShanghaiMonthEnd(new Date("2024-02-29T04:00:00.000Z")), true);
  assert.equal(isShanghaiMonthEnd(new Date("2024-02-28T04:00:00.000Z")), false);
  assert.equal(isShanghaiMonthEnd(new Date("2026-04-30T04:00:00.000Z")), true);
  assert.equal(isShanghaiMonthEnd(new Date("2026-05-31T04:00:00.000Z")), true);
  assert.equal(isShanghaiMonthEnd(new Date("2026-05-30T04:00:00.000Z")), false);
});

test("month-end top-up tasks skip automatic runs before the last day", () => {
  const nonMonthEnd = new Date("2026-11-29T04:00:00.000Z");
  const monthEnd = new Date("2026-11-30T04:00:00.000Z");

  assert.equal(isMonthEndTopUpTask(MONTH_END_TASKS), true);
  assert.equal(isMonthEndTopUpTask(["batchArenaClearTickets"]), false);
  assert.equal(
    shouldSkipMonthEndTask({
      taskKeys: MONTH_END_TASKS,
      source: "nas-cron",
      now: nonMonthEnd,
    }),
    true,
  );
  assert.equal(
    shouldSkipMonthEndTask({
      taskKeys: MONTH_END_TASKS,
      source: "nas-cron",
      now: monthEnd,
    }),
    false,
  );
  assert.equal(
    shouldSkipMonthEndTask({
      taskKeys: MONTH_END_TASKS,
      source: "nas-manual",
      now: nonMonthEnd,
    }),
    false,
  );
});

test("next run points to the real month end instead of cron day 28", () => {
  assert.equal(
    getNextMonthEndCronRun(
      "0 12 28-31 * *",
      new Date("2026-11-28T02:00:00.000Z"),
    ).toISOString(),
    "2026-11-30T04:00:00.000Z",
  );
  assert.equal(
    getNextMonthEndCronRun(
      "0 12 28-31 * *",
      new Date("2026-11-30T07:47:00.000Z"),
    ).toISOString(),
    "2026-12-31T04:00:00.000Z",
  );
});

test("the execution guard runs before account locks are acquired", async () => {
  const server = await readFile(
    new URL("../render-backend/server.js", import.meta.url),
    "utf8",
  );
  const guard = server.indexOf("shouldSkipMonthEndTask({ taskKeys, source })");
  const accountLocks = server.indexOf(
    "const taskLease = await tokenLockQueue.acquireAll",
  );

  assert.ok(guard >= 0);
  assert.ok(accountLocks > guard);
});
