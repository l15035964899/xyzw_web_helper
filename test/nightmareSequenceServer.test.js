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

test("nightmare scheduled tasks gate every other cron and retain one catch-up", () => {
  assert.match(server, /nightmareSequenceGate\.wait\(task\.id/);
  assert.match(server, /已在十殿等待队列中，忽略重复触发/);
  assert.match(server, /十殿序列结束，开始补跑任务/);
});

test("nightmare tasks cannot be triggered from the scheduled task list", () => {
  assert.match(
    server,
    /app\.post\("\/api\/tasks\/:id\/run"[\s\S]*?parseTaskKeys\(task\)\.includes\("nightmareChallenge"\)[\s\S]*?status\(409\)/,
  );
});

test("automatic nightmare sequence is fixed to Sunday 23:50 and starts cross-week teams in parallel", () => {
  assert.match(server, /50 23 \* \* 0/);
  assert.match(server, /Promise\.allSettled\(crossWeekTeams\.map\(runTeam\)\)/);
  assert.match(server, /nightmareSingleTeam: true/);
  assert.match(server, /crossWeek: false/);
  assert.match(server, /restoreFormationsOnComplete: false/);
});

test("nightmare failures release the global gate for unattended scheduling", () => {
  assert.match(server, /phase: "blocked-cleanup"/);
  assert.match(server, /releaseBlockedNightmareGateAfterCleanup/);
  assert.match(server, /nightmareGateLease\?\.release\(\)/);
  assert.doesNotMatch(server, /nightmareGateLease\?\.hold\(\)/);
  assert.match(server, /该状态不再占用全局闸门/);
});

test("later sequence teams retry pillow preparation ten times then skip", () => {
  assert.match(server, /NIGHTMARE_PREPARATION_ATTEMPTS : 1/);
  assert.match(server, /status: "skipped"/);
  assert.match(server, /已跳过并继续后续队伍/);
  assert.match(runner, /NIGHTMARE_PREPARATION_ATTEMPTS = 10/);
  assert.match(runner, /NIGHTMARE_PREPARATION_RETRY_DELAY_MS = 10_000/);
  assert.match(runner, /await this\.dismissChallenge\(team\)/);
  assert.match(runner, /reconnectAllAfterPreparationFailure/);
});

test("nightmare challenge runs free lottery after all participating accounts finish", () => {
  assert.match(server, /runNightmareLotteryAfterChallenge\(\{/);
  assert.match(server, /lotterySettings: nightmareExecution\.lottery/);
  assert.match(
    lottery,
    /nightmare_claimweekreward[\s\S]*nightmare_clickturntable/,
  );
  assert.match(lottery, /nightmare_claimturnrewardtimes|claimFiveDrawReward/);
});
