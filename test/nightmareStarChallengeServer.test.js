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
const constants = await readFile(
  new URL("../src/utils/batch/constants.js", import.meta.url),
  "utf8",
);
const batchView = await readFile(
  new URL("../src/views/BatchDailyTasks.vue", import.meta.url),
  "utf8",
);
const nightmareApi = await readFile(
  new URL("../src/api/nightmare.js", import.meta.url),
  "utf8",
);
const nightmareModal = await readFile(
  new URL(
    "../src/components/Nightmare/NightmareConfigModal.vue",
    import.meta.url,
  ),
  "utf8",
);

test("star challenge task derives the enabled team member union on the server", () => {
  assert.match(server, /getNightmareStarAccountIds\(settings\.teams\)/);
  assert.match(server, /十殿星级挑战必须单独放在一个定时任务中/);
  assert.match(
    server,
    /十殿星级挑战将处理启用十殿队伍成员并集，共 \$\{tokenIds\.length\} 个账号/,
  );
});

test("star challenge is registered as an independent native task", () => {
  assert.match(nativeTasks, /nightmareStarChallenge: \{/);
  assert.match(nativeTasks, /case "nightmareStarChallenge": \{/);
  assert.match(nativeTasks, /runNightmareStarChallenge\(/);
  assert.match(constants, /value: "nightmareStarChallenge"/);
  assert.match(batchView, /"nightmareStarChallenge"/);
  assert.match(batchView, /cronExpression = "55 23 \* \* 0"/);
});

test("nightmare settings UI exposes challenge, claim and three draw switches", () => {
  assert.match(nightmareModal, /十殿星级挑战/);
  assert.match(nightmareModal, /draft\.starChallenge\.challengeEnabled/);
  assert.match(nightmareModal, /draft\.starChallenge\.autoClaim/);
  assert.match(nightmareModal, /draft\.starChallenge\.autoDraw/);
  assert.match(nightmareModal, /draft\.starChallenge\.drawCopper/);
  assert.match(nightmareModal, /draft\.starChallenge\.drawSilver/);
  assert.match(nightmareModal, /draft\.starChallenge\.drawGold/);
  assert.match(nightmareModal, /每层只挑战 1 次/);
  assert.doesNotMatch(
    nightmareModal,
    /失败后会从第一层重新开始；符咒只准备 1～6 层各 1 张/,
  );
  assert.doesNotMatch(nightmareModal, /账号需自行当周通关普通十殿第 8 层/);
});

test("batch daily dungeon tab starts star challenge for selected accounts", () => {
  assert.match(batchView, />\s*十殿星级挑战\s*</);
  assert.match(batchView, /startNightmareStarChallengeNow/);
  assert.match(batchView, /startNightmareStarChallenge\(scheduleTokenIds\)/);
  assert.match(
    batchView,
    /mapLocalTokenIdsToScheduleIds\(\s*selectedTokens\.value,\s*tokens\.value,\s*nasTokenIdMap\.value/,
  );
  assert.match(
    batchView,
    /<n-tab-pane name="dungeon" tab="副本">[\s\S]*十殿星级挑战/,
  );
  const starButton = batchView.match(
    /<n-button\s+size="small"\s+:loading="startingNightmareStarChallenge"[\s\S]*?十殿星级挑战\s*<\/n-button>/,
  )?.[0];
  assert.ok(starButton);
  assert.doesNotMatch(starButton, /type="success"/);
  assert.match(nightmareApi, /\/api\/nightmare\/star-challenge/);
  assert.match(nightmareApi, /body: \{ token_ids: tokenIds \}/);
  assert.match(server, /app\.post\("\/api\/nightmare\/star-challenge"/);
  assert.match(server, /nightmareStarManualPending/);
  assert.match(server, /req\.body\?\.token_ids/);
  assert.match(server, /selected_tasks: \["nightmareStarChallenge"\]/);
  assert.match(server, /nightmareStarManual: true/);
  assert.match(server, /manualSelection/);
});

test("batch daily exposes a dedicated nightmare tab with ordinary and star lottery-only actions", () => {
  const nightmareTab = batchView.match(
    /<n-tab-pane name="nightmare" tab="十殿">([\s\S]*?)<\/n-tab-pane>/,
  )?.[1];
  assert.ok(nightmareTab);
  assert.match(nightmareTab, /@click="startNightmareLotteryNow"/);
  assert.match(nightmareTab, />\s*十殿抽奖\s*</);
  assert.match(nightmareTab, /@click="startNightmareStarLotteryNow"/);
  assert.match(nightmareTab, />\s*星级挑战抽奖\s*</);
  assert.match(batchView, /startNightmareLottery\(scheduleTokenIds\)/);
  assert.match(batchView, /startNightmareStarLottery\(scheduleTokenIds\)/);
  assert.match(nightmareApi, /export function startNightmareLottery/);
  assert.match(nightmareApi, /requestBatchServer\("\/api\/nightmare\/lottery"/);
  assert.match(nightmareApi, /export function startNightmareStarLottery/);
  assert.match(
    nightmareApi,
    /requestBatchServer\("\/api\/nightmare\/star-lottery"/,
  );
});

test("manual lottery endpoints run only the requested draw flow", () => {
  assert.match(server, /app\.post\("\/api\/nightmare\/lottery"/);
  assert.match(server, /nightmareLotteryManualPending/);
  assert.match(server, /nightmareLotteryManual: true/);
  assert.match(server, /isNightmareLotteryManual/);
  assert.match(server, /手动十殿抽奖开始/);
  assert.match(
    server,
    /app\.post\("\/api\/nightmare\/star-lottery"[\s\S]*?drawOnly: true/,
  );
  assert.match(server, /nightmareStarDrawOnly: drawOnly/);
  assert.match(
    nativeTasks,
    /const drawOnly = Boolean\(task\?\.options\?\.nightmareStarDrawOnly\)/,
  );
  assert.match(
    nativeTasks,
    /drawOnly[\s\S]*?challengeEnabled: false[\s\S]*?autoClaim: false[\s\S]*?autoDraw: true/,
  );
});

test("automatic nightmare sequence runs weekly star challenge before free lottery", () => {
  assert.match(server, /starChallenge: settings\.starChallenge/);
  assert.match(
    server,
    /if \(nightmareExecution\.kind === "sequence"\)[\s\S]*?maybeRunNightmareStarWeeklyChallenge\(\{[\s\S]*?maybeRunNightmareWeeklyLottery\(\{/,
  );
  assert.match(
    server,
    /starChallengeSettings: nightmareExecution\.starChallenge/,
  );
  assert.match(server, /isNightmareWeeklyBatchComplete\(batch\)/);
  assert.match(server, /batch\.starChallengeCompletedAt/);
  assert.match(server, /starChallengeStatus: "running"/);
  assert.match(server, /starChallengeStatus: starChallenge\.hadErrors/);
  assert.match(
    server,
    /!result\.success \|\| starChallenge\.hadErrors \|\| lottery\.hadErrors/,
  );
});
