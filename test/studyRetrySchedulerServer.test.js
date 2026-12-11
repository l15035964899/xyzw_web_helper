import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const server = await readFile(
  new URL("../render-backend/server.js", import.meta.url),
  "utf8",
);
const nativeTasks = await readFile(
  new URL("../render-backend/lib/nativeBatchTasks.js", import.meta.url),
  "utf8",
);
const batchScheduleApi = await readFile(
  new URL("../src/api/batchSchedules.js", import.meta.url),
  "utf8",
);
const batchDaily = await readFile(
  new URL("../src/views/BatchDailyTasks.vue", import.meta.url),
  "utf8",
);

test("scheduled study tasks receive the persistent daily retry store", () => {
  assert.match(server, /studyRetryStore: studyRetryStateStore/);
  assert.match(nativeTasks, /sessionForToken\(token\)/);
  assert.doesNotMatch(nativeTasks, /STUDY_DAILY_ATTEMPT_LIMIT/);
});

test("daily study retry cron and status API are registered", () => {
  assert.match(server, /STUDY_RETRY_CRON/);
  assert.match(server, /runDueStudyRetries\(\)/);
  assert.match(server, /app\.get\("\/api\/study-retry\/status"/);
  assert.match(server, /答题每日补答/);
  assert.match(server, /app\.get\("\/api\/study\/unmatched-questions"/);
  assert.match(server, /study-unmatched-questions\.json/);
});

test("manual batch study runs through the server retry-aware endpoint", () => {
  assert.match(server, /app\.post\("\/api\/study\/run"/);
  assert.match(batchScheduleApi, /export async function runServerStudy/);
  assert.match(batchDaily, /@click="runServerStudyManual"/);
  assert.match(batchDaily, /await runServerStudy\(serverTokenIds\)/);
  assert.doesNotMatch(batchDaily, /@click="batchStudy"[\s\S]{0,100}一键答题/);
});
