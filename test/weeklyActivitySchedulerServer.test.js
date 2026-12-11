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
const dockerfile = await readFile(
  new URL("../Dockerfile.nas-all", import.meta.url),
  "utf8",
);

test("server pre-gates weird-tower tasks before account locks and connections", () => {
  const gate = server.indexOf("splitWeeklyTaskKeys(");
  const lock = server.indexOf(
    "const taskLease = await tokenLockQueue.acquireAll",
  );
  assert.ok(gate > 0);
  assert.ok(lock > gate);
  assert.match(server, /claimWeeklyGateSkipLog/);
  assert.match(server, /已在获取账号锁和连接前跳过/);
});

test("server verifies game activities before weird-tower writes", () => {
  assert.match(
    server,
    /client\.sendWithPromise\("activity_get", \{\}, 8_000\)/,
  );
  assert.match(server, /已停止怪异塔写操作/);
  assert.match(server, /weeklyActivityStateStore\.verify/);
});

test("weekly state APIs and Friday refresh crons are registered", () => {
  assert.match(server, /app\.get\("\/api\/weekly-activity\/state"/);
  assert.match(server, /app\.post\("\/api\/weekly-activity\/refresh"/);
  assert.match(server, /"5 0 \* \* 5"/);
  assert.match(server, /"5 12 \* \* 5"/);
  assert.match(server, /weeklyActivityStateStore\.initialize\(\)/);
});

test("blocked pure tower tasks skip start logs and weekly gate logs are deduplicated", () => {
  assert.match(server, /isPureWeirdTowerTask/);
  assert.match(server, /claimWeeklyGateSkipLog/);
  assert.match(server, /shouldLogWeeklyGateSkip/);
  assert.match(server, /已在获取账号锁和连接前跳过/);
});

test("tower execution loops stop at their Shanghai window deadlines", () => {
  assert.match(nativeTasks, /towerClimbEndAt/);
  assert.match(nativeTasks, /本期怪异塔爬塔窗口已结束，不再重试/);
  assert.match(nativeTasks, /towerMaintenanceEndAt/);
  assert.match(nativeTasks, /怪异塔收尾窗口已结束/);
});

test("server image includes the shared weekly activity time module", () => {
  assert.match(
    dockerfile,
    /COPY src\/utils\/weeklyActivity\.js \/src\/utils\/weeklyActivity\.js/,
  );
});
