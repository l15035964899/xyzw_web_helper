import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const pushingLevels = await readFile(
  new URL("../src/views/PushingLevels.vue", import.meta.url),
  "utf8",
);
const batchDaily = await readFile(
  new URL("../src/views/BatchDailyTasks.vue", import.meta.url),
  "utf8",
);

test("main push page keeps server and browser modes with server as default", () => {
  assert.match(
    pushingLevels,
    /localStorage\.getItem\("push-execution-mode"\) \|\| "nas"/,
  );
  assert.match(pushingLevels, /<n-radio value="nas">服务器推图<\/n-radio>/);
  assert.match(pushingLevels, /<n-radio value="browser">浏览器<\/n-radio>/);
  assert.match(pushingLevels, /开始服务器推图/);
  assert.match(pushingLevels, /强制停止服务器/);
});

test("server push controls cap concurrency at five and expose recovery settings", () => {
  assert.match(
    pushingLevels,
    /v-model:value="nasMaxConcurrent"[\s\S]*?:max="5"/,
  );
  assert.match(pushingLevels, /v-model:value="autoUpgradeHangup"/);
  assert.match(
    pushingLevels,
    /v-model:value="kickReloginDelayMinutes"[\s\S]*?:max="120"/,
  );
  assert.match(pushingLevels, /自动任务需要任一推图账号时/);
  assert.match(pushingLevels, /手动停止会立即断开连接/);
  assert.match(pushingLevels, /isAccountInActiveNasRun/);
  assert.match(pushingLevels, /"waiting-recovery": "等待自动恢复"/);
  assert.match(
    pushingLevels,
    /当前关卡连续失败次数，达到 10 次后停止该账号推图/,
  );
  assert.match(pushingLevels, /普通异常会按\s*30 秒至 5\s*分钟退避并自动重连/);
  assert.match(pushingLevels, /const LEVEL_FAILURE_LIMIT = 10/);
  assert.match(pushingLevels, /本关失败 \{\{ card\.levelFailures \}\} \/ 10/);
  assert.match(
    pushingLevels,
    /totalTime:\s*account\.battleDurationSeconds \|\| account\.battleTime \|\| 0/,
  );
});

test("server push page is a control surface and never stops the run during unmount", () => {
  const unmount = pushingLevels.match(
    /onBeforeUnmount\(\(\) => \{([\s\S]*?)\n\}\);/,
  )?.[1];
  assert.ok(unmount);
  assert.doesNotMatch(unmount, /stopPushingRun|stopActiveNasRun/);
  assert.match(unmount, /clearInterval\(nasPollTimer\)/);
});

test("batch daily does not add a second server push entry", () => {
  assert.doesNotMatch(batchDaily, /pushing\/runs|(?:NAS|服务器) 推图/i);
});
