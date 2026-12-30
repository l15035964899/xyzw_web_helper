import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const server = await readFile(
  new URL("../render-backend/server.js", import.meta.url),
  "utf8",
);
const runner = await readFile(
  new URL("../render-backend/lib/nightmareRunner.js", import.meta.url),
  "utf8",
);
const lottery = await readFile(
  new URL("../render-backend/lib/nightmareLottery.js", import.meta.url),
  "utf8",
);
const weeklyBatch = await readFile(
  new URL("../render-backend/lib/nightmareWeeklyBatch.js", import.meta.url),
  "utf8",
);
const nightmareModal = await readFile(
  new URL(
    "../src/components/Nightmare/NightmareConfigModal.vue",
    import.meta.url,
  ),
  "utf8",
);
const nightmareApi = await readFile(
  new URL("../src/api/nightmare.js", import.meta.url),
  "utf8",
);

test("nightmare scheduled tasks gate every other cron and retain one catch-up", () => {
  assert.match(server, /nightmareSequenceGate\.wait\(task\.id/);
  assert.match(server, /已在十殿等待队列中，忽略重复触发/);
  assert.match(server, /十殿序列结束，开始补跑任务/);
});

test("manual rerun of automatic nightmare executes the scheduled sequence task", () => {
  const route = server.slice(
    server.indexOf('app.post("/api/tasks/:id/run"'),
    server.indexOf('app.post("/api/tasks/:id/run-once"'),
  );
  assert.doesNotMatch(route, /nightmareChallenge/);
  assert.match(route, /executeTask\(task, \{ source: "nas-manual" \}\)/);
  assert.match(
    nightmareApi,
    /\.selectedTasks \|\| \[\]\)\.includes\("nightmareChallenge"\)/,
  );
  assert.match(
    nightmareApi,
    /\/api\/tasks\/\$\{encodeURIComponent\(task\.id\)\}\/run/,
  );
  assert.match(nightmareModal, /startNightmareSequence/);
  assert.match(nightmareModal, /立即执行自动序列/);
  assert.match(nightmareModal, /startNightmareTeam/);
  assert.match(nightmareModal, /手动执行当前队伍/);
  assert.doesNotMatch(nightmareModal, /连接关闭、超时、限流等临时故障/);
  assert.doesNotMatch(nightmareModal, /不会购买付费次数/);
});

test("automatic nightmare sequence is fixed to Sunday 23:50 and starts cross-week teams in parallel", () => {
  assert.match(server, /50 23 \* \* 0/);
  assert.match(
    server,
    /Promise\.allSettled\(\s*crossWeekTeams\.map\(runTeam\)/,
  );
  assert.match(server, /findNightmareCrossWeekReplacement\(snapshot/);
  assert.match(server, /shouldPauseForCrossWeek\(/);
  assert.match(server, /promoteNightmareCrossWeekTeam\(state, candidate\.id/);
  assert.match(server, /crossWeekTeams = \[promoted\]/);
  assert.match(server, /跨周锚点顺延/);
  assert.match(server, /nightmareSingleTeam: true/);
  assert.match(server, /crossWeek: false/);
  assert.match(server, /restoreFormationsOnComplete: false/);
  assert.match(server, /leaderOnly: resumeCrossWeek/);
  assert.match(server, /connectCurrentTeam\(\{\s*leaderOnly: resumeCrossWeek/);
});

test("nightmare failures release the global gate for unattended scheduling", () => {
  assert.match(server, /phase: "blocked-cleanup"/);
  assert.match(server, /releaseBlockedNightmareGateAfterCleanup/);
  assert.match(server, /nightmareGateLease\?\.release\(\)/);
  assert.doesNotMatch(server, /nightmareGateLease\?\.hold\(\)/);
  assert.match(server, /该状态不再占用全局闸门/);
  assert.match(server, /本次尝试异常中止，但已确认没有残留队伍/);
  assert.match(server, /十殿序列队伍“\$\{team\.name\}”临时故障/);
  assert.match(
    server,
    /连续 \$\{NIGHTMARE_OPERATION_RETRY_LIMIT\} 次自动重试仍失败/,
  );
});

test("all sequence and manual teams retry pillow preparation ten times", () => {
  assert.match(
    server,
    /preparationMaxAttempts: NIGHTMARE_PREPARATION_ATTEMPTS/,
  );
  assert.match(server, /arenaFormations: nightmareExecution\.arenaFormations/);
  assert.match(
    server,
    /runner\.prepareWithRetry\(team, \{\s*maxAttempts: NIGHTMARE_PREPARATION_ATTEMPTS/,
  );
  assert.match(server, /status: "skipped"/);
  assert.match(server, /已跳过并继续后续队伍/);
  assert.match(runner, /NIGHTMARE_PREPARATION_ATTEMPTS = 10/);
  assert.match(runner, /NIGHTMARE_PREPARATION_RETRY_DELAY_MS = 10_000/);
  assert.match(runner, /NIGHTMARE_CREATE_RECOVERY_ATTEMPTS = 10/);
  assert.match(runner, /NIGHTMARE_DISMISS_ATTEMPTS = 10/);
  assert.match(runner, /NIGHTMARE_RECONNECT_ATTEMPTS = 10/);
  assert.match(runner, /NIGHTMARE_RESTORE_ROOM_ATTEMPTS = 10/);
  assert.match(runner, /NIGHTMARE_LEADER_COMPLETE_ATTEMPTS = 10/);
  assert.match(runner, /NIGHTMARE_RESTORE_FORMATION_ATTEMPTS = 10/);
  assert.match(runner, /NIGHTMARE_OPERATION_RETRY_LIMIT = 10/);
  assert.match(server, /NIGHTMARE_OPERATION_RETRY_LIMIT \+ 1/);
  assert.match(server, /restoreNightmareSequenceFormationsOnce/);
  assert.match(server, /十殿阵容恢复临时失败/);
  assert.match(runner, /跨周恢复连接失败/);
  assert.match(lottery, /maxRounds = 11/);
  assert.match(runner, /createTeamWithRecovery/);
  assert.match(runner, /reconnectAllAfterPreparationFailure/);
  assert.match(runner, /全部账号连接已断开，且不恢复竞技场阵容/);
  assert.match(runner, /await this\.dismissChallenge\(team\)/);
  assert.doesNotMatch(runner, /waitBeforePreparationRetry/);
});

test("nightmare challenge runs free lottery after all participating accounts finish", () => {
  assert.match(server, /maybeRunNightmareWeeklyLottery\(\{/);
  assert.match(server, /isNightmareWeeklyBatchComplete\(batch\)/);
  assert.match(server, /weeklyTeams/);
  assert.match(weeklyBatch, /nightmare-weekly-batch/);
  assert.match(server, /lotterySettings: nightmareExecution\.lottery/);
  assert.match(
    lottery,
    /nightmare_claimweekreward[\s\S]*nightmare_clickturntable/,
  );
  assert.match(lottery, /nightmare_claimturnrewardtimes|claimFiveDrawReward/);
});

test("each successful team immediately draws only its pending members and persists cooldown progress", () => {
  assert.match(server, /onTeamCompleted: \(team\) =>/);
  assert.match(server, /runNightmareTeamLotteryEarly\(/);
  assert.match(server, /notifyTeamCompleted/);
  assert.match(server, /maxRounds: 1/);
  assert.match(server, /stopOnRateLimit: true/);
  assert.match(server, /completedNightmareLotteryTokenIds\(batch\)/);
  assert.match(server, /updateNightmareWeeklyBatchLotteryAccounts/);
  assert.match(server, /DEFAULT_NIGHTMARE_LOTTERY_ACCOUNT_DELAY_MS/);
  assert.match(server, /initialDelayMs/);
  assert.match(server, /服务器仍处于十殿寻宝限流冷却/);
});

test("incomplete configured rosters cannot reach battle and are cleaned up safely", () => {
  assert.match(runner, /已中止本次开战/);
  assert.match(runner, /已禁止开战/);
  assert.match(runner, /已禁止开始任何战斗/);
  assert.match(runner, /verifyRoomRoster\(roomInfo\)/);
  assert.match(runner, /error\.roomRosterIncomplete/);
  assert.match(runner, /error\.teamJoinFailure/);
  assert.match(runner, /error\.rosterTokenIds/);
});
