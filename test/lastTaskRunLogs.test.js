import assert from "node:assert/strict";
import test from "node:test";
import { selectLastTaskRunLogs } from "../src/utils/lastTaskRunLogs.js";

test("last task logs select the newest run id and display it chronologically", () => {
  const result = selectLastTaskRunLogs([
    {
      id: "newer-null",
      run_id: null,
      level: "info",
      message: "等待下一次执行",
      created_at: "2026-11-28T04:05:00.000Z",
    },
    {
      id: "newest",
      run_id: "run-new",
      level: "error",
      message: "账号 A 失败",
      created_at: "2026-11-28T04:03:00.000Z",
    },
    {
      id: "middle",
      run_id: "run-new",
      level: "warning",
      message: "账号 B 警告",
      created_at: "2026-11-28T04:02:00.000Z",
    },
    {
      id: "oldest",
      run_id: "run-old",
      level: "success",
      message: "旧运行完成",
      created_at: "2026-11-28T03:00:00.000Z",
    },
  ]);

  assert.equal(result.runId, "run-new");
  assert.deepEqual(
    result.logs.map((entry) => entry.id),
    ["middle", "newest"],
  );
  assert.equal(result.startedAt, "2026-11-28T04:02:00.000Z");
  assert.equal(result.finishedAt, "2026-11-28T04:03:00.000Z");
  assert.deepEqual(result.counts, {
    error: 1,
    warning: 1,
    success: 0,
    info: 0,
  });
});

test("legacy task logs without run ids fall back to the latest 200 entries", () => {
  const entries = Array.from({ length: 205 }, (_, index) => ({
    id: String(index),
    level: "info",
    message: `日志 ${index}`,
    created_at: new Date(1_788_000_000_000 + index * 1000).toISOString(),
  }));
  const result = selectLastTaskRunLogs(entries);

  assert.equal(result.runId, null);
  assert.equal(result.logs.length, 200);
  assert.equal(result.logs.at(-1).id, "204");
  assert.equal(result.logs[0].id, "5");
});
