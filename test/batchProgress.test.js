import assert from "node:assert/strict";
import test from "node:test";
import { calculateBatchProgress } from "../src/utils/batchProgress.js";

test("in-page batch progress reflects completed, failed, stopped and pending accounts", () => {
  const ids = ["a", "b", "c", "d"];
  assert.equal(
    calculateBatchProgress(
      ids,
      { a: "completed", b: "failed", c: "running", d: "waiting" },
      true,
    ),
    50,
  );
  assert.equal(
    calculateBatchProgress(
      ids,
      { a: "completed", b: "pending", c: "stopped", d: "skipped" },
      true,
    ),
    100,
  );
});

test("progress is hidden for server tasks and stale completed browser runs", () => {
  assert.equal(calculateBatchProgress(["a"], { a: "completed" }, false), null);
  assert.equal(calculateBatchProgress(["server-task-id"], {}, true), null);
  assert.equal(calculateBatchProgress([], {}, true), null);
});
