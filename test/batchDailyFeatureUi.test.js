import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const batchDaily = await readFile(
  new URL("../src/views/BatchDailyTasks.vue", import.meta.url),
  "utf8",
);
const tasksArena = await readFile(
  new URL("../src/utils/batch/tasksArena.js", import.meta.url),
  "utf8",
);
const weirdTower = await readFile(
  new URL("../src/components/Tower/WeirdTowerStatus.vue", import.meta.url),
  "utf8",
);
const identityCard = await readFile(
  new URL("../src/components/Common/IdentityCard.vue", import.meta.url),
  "utf8",
);
const batchConstants = await readFile(
  new URL("../src/utils/batch/constants.js", import.meta.url),
  "utf8",
);

test("batch daily exposes arena ticket clearing with a 100-fight limit", () => {
  assert.match(batchDaily, /@click="showArenaClearModal = true"/);
  assert.match(batchDaily, /title="竞技场清票"/);
  assert.match(batchDaily, /v-model:value="arenaClearCount"[\s\S]*?:max="100"/);
  assert.match(batchDaily, /无论战斗胜负或单场异常都会继续下一场/);
  assert.match(batchDaily, /上海时间 06:00-22:00\s+开放/);
  assert.match(tasksArena, /timeZone: "Asia\/Shanghai"/);
  assert.match(tasksArena, /不在开放时间，跳过竞技场清票/);
});

test("scheduled charm task exposes independent layer and quantity controls", () => {
  assert.match(
    batchDaily,
    /taskForm\.selectedTasks\.includes\('nightmareCharmPurchase'\)/,
  );
  assert.match(batchDaily, /抢符咒层级与目标数量/);
  assert.match(batchDaily, /taskForm\.charmLayers\.includes\(layer\.value\)/);
  assert.match(
    batchDaily,
    /v-model:value="taskForm\.charmTargets\[layer\.value\]"/,
  );
  assert.match(batchDaily, /未勾选的层不会查询、购买或记录未抢到警告/);
  assert.match(
    batchDaily,
    /taskForm\.selectedTasks\.includes\('batchArenaClearTickets'\)/,
  );
});

test("nightmare scheduled task can manually rerun the complete automatic sequence", () => {
  assert.match(batchDaily, /50 23 \* \* 0/);
  assert.doesNotMatch(batchDaily, /自动十殿请到十殿配置页单队开始挑战/);
  assert.match(batchDaily, /异常停止后可点击任务的“执行”立即重跑完整自动序列/);
  assert.match(batchDaily, /按十殿配置页顺序执行所有启用队伍/);
});

test("execution log progress is tied to active in-page batch accounts", () => {
  assert.match(batchDaily, /calculateBatchProgress/);
  assert.match(batchDaily, /v-if="batchProgress !== null"/);
  assert.match(batchDaily, /本页账号进度/);
  assert.doesNotMatch(batchDaily, /currentProgress/);
});
test("scheduled task list exposes the latest execution log after delete", () => {
  assert.match(
    batchDaily,
    /删除\s*<\/n-button>\s*<n-button\s+size="tiny"\s+@click="openTaskRunLogs\(task\)"[\s\S]*?上次执行日志\s*<\/n-button>/,
  );
  assert.match(batchDaily, /title="上次执行日志"/);
  assert.match(batchDaily, /selectLastTaskRunLogs/);
  assert.match(batchDaily, /taskId:\s*task\.id,[\s\S]*?limit:\s*5000/);
});

test("scheduled task deletion requires confirmation with task details", () => {
  assert.match(batchDaily, /confirmScheduledTaskDeletion\(task,/);
  assert.match(
    batchDaily,
    /confirm:\s*\(options\)\s*=>\s*dialog\.warning\(options\)/,
  );
  assert.match(
    batchDaily,
    /onConfirm:\s*async\s*\(confirmedTask\)[\s\S]*?deleteServerSchedule\(confirmedTask\.id\)[\s\S]*?loadScheduledTasks\(\)/,
  );
});

test("both task log views use the all, info, warn and error selector", () => {
  assert.match(
    batchDaily,
    /v-model:value="taskRunLogType"[\s\S]*?:options="LOG_TYPE_FILTER_OPTIONS"/,
  );
  assert.match(
    batchDaily,
    /v-model:value="logTypeFilter"[\s\S]*?:options="LOG_TYPE_FILTER_OPTIONS"/,
  );
  assert.doesNotMatch(batchDaily, /filterErrorsOnly|只看错误/);
  assert.match(batchDaily, /v-for="log in filteredTaskRunLogs"/);
});

test("monthly war guess leaves its activity window to the game server", () => {
  assert.doesNotMatch(
    batchDaily,
    /isWarGuessActivityOpen|warGuessActivityTip|getWarGuessActivityState|warGuessSchedule/,
  );
  assert.match(
    batchDaily,
    /@click="openWarGuessModal"\s+:disabled="isRunning \|\| selectedTokens\.length === 0"/,
  );
  assert.match(
    batchDaily,
    /@click="handleWarGuessCheer"\s+:disabled="!selectedWarGuessLegionId \|\| isRunning"/,
  );
});

test("Apex guessing keeps one action button and the scheduled task option", () => {
  assert.match(batchDaily, /@click="batchApexGuess\(\)"/);
  assert.doesNotMatch(batchDaily, /openApexGuessSchedule|逐鹿盐山定时任务/);
  assert.equal(
    (batchDaily.match(/>\s*逐鹿盐山竞猜\s*<\/n-button>/g) || []).length,
    1,
  );
  assert.match(batchDaily, /"batchApexGuess"/);
});

test("monthly top-up UI marks month-end tasks and browser arena failures", () => {
  assert.match(batchDaily, /v-if="isMonthEndTopUpTask\(task\)"/);
  assert.match(batchDaily, /仅月末/);
  assert.match(tasksArena, /const safetyMaxFights = ARENA_TARGET/);
  assert.match(tasksArena, /reachedTarget \? "completed" : "failed"/);
});

test("weird tower quick actions are consolidated and capped at 400 climbs", () => {
  assert.match(batchDaily, /v-model:value="weirdTowerMaxClimb"/);
  assert.match(batchDaily, /:max="MAX_WEIRD_TOWER_MAX_CLIMB"/);
  assert.match(batchDaily, /@click="batchUseAndMergeItems"/);
  assert.doesNotMatch(batchDaily, /@click="batchUseItems"/);
  assert.doesNotMatch(batchDaily, /@click="batchMergeItems"/);
  assert.doesNotMatch(batchDaily, /@click="batchClaimFreeEnergy"/);
});

test("batch daily displays the server weekly state and gates tower actions separately", () => {
  assert.match(batchDaily, /当前活动周：\{\{ weeklyActivityState\?\.weekLabel/);
  assert.match(batchDaily, /loadWeeklyActivityState/);
  assert.match(batchDaily, /isScheduledTaskAllowedInWeeklyWindow/);
  assert.match(batchDaily, /hasEnabledScheduledTasks/);
  assert.doesNotMatch(batchDaily, /requestWeeklyActivityRefresh/);
  assert.doesNotMatch(batchDaily, /上一期怪异塔：/);
  assert.doesNotMatch(batchDaily, /怪异塔收尾截止/);
  assert.doesNotMatch(batchDaily, /周期与游戏一致/);
  assert.doesNotMatch(batchDaily, /立即刷新/);
  assert.match(
    batchDaily,
    /@click="climbWeirdTower"[\s\S]*?!isWeirdTowerActivityOpen/,
  );
  assert.match(
    batchDaily,
    /@click="batchUseAndMergeItems"[\s\S]*?!isWeirdTowerMaintenanceOpen/,
  );
});

test("monthly cheering modal exposes reward claiming and scheduled task choice", () => {
  assert.match(batchDaily, /@click="handleWarGuessClaimRewards"/);
  assert.match(batchDaily, /领取月赛奖励/);
  assert.match(batchConstants, /月赛助威领奖/);
  assert.match(batchConstants, /warGuessClaimRewards/);
});

test("task picker removes duplicate weird-tower sub-actions", () => {
  assert.doesNotMatch(batchDaily, /"batchUseItems"/);
  assert.doesNotMatch(batchDaily, /"batchMergeItems"/);
  assert.doesNotMatch(batchDaily, /"batchClaimFreeEnergy"/);
  assert.doesNotMatch(batchConstants, /value: "batchUseItems"/);
  assert.doesNotMatch(batchConstants, /value: "batchMergeItems"/);
  assert.doesNotMatch(batchConstants, /value: "batchClaimFreeEnergy"/);
});

test("single-account weekly state uses the shared calendar and separates tower maintenance", () => {
  assert.match(weirdTower, /calculateWeeklyActivityState/);
  assert.match(weirdTower, /isWeirdTowerMaintenanceOpen/);
  assert.match(
    weirdTower,
    /:disabled="!isWeirdTowerMaintenanceOpen"[\s\S]*?@click="startUseItems"/,
  );
  assert.doesNotMatch(weirdTower, /2025-12-12T12:00:00/);
  assert.match(identityCard, /calculateWeeklyActivityState/);
  assert.doesNotMatch(identityCard, /2025-12-12T12:00:00/);
});
