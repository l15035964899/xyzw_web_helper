import assert from "node:assert/strict";
import test from "node:test";
import {
  claimLegacyHangUp,
  createNativeTaskDefinitions,
  NATIVE_TASK_CATALOG,
  runNativeBatchTask,
} from "../render-backend/lib/nativeBatchTasks.js";
import { StudyRetryStateStore } from "../render-backend/lib/studyRetryState.js";
import { availableTasks } from "../src/utils/batch/constants.js";
import { calculateWeeklyActivityState } from "../src/utils/weeklyActivity.js";

function token() {
  return { id: "account-a", name: "测试账号" };
}

const STUDY_QUESTION = "《三国演义》中，「大意失街亭」的是马谩？";

function createStudyClient({
  totalQuestions = 10,
  correctAnswerIndexes = new Set(),
  disconnectAtAnswer = null,
  gameExhaustAtStart = null,
} = {}) {
  const beginTime = Math.floor(Date.now() / 1000);
  const answerCalls = [];
  const rewardCalls = [];
  let maxCorrectNum = 0;
  let startCalls = 0;

  return {
    connected: true,
    answerCalls,
    rewardCalls,
    get startCalls() {
      return startCalls;
    },
    async sendWithPromise(cmd, params = {}) {
      if (cmd === "study_startgame") {
        startCalls += 1;
        if (gameExhaustAtStart !== null && startCalls >= gameExhaustAtStart) {
          throw new Error("[3100080] 今日答题次数已用完");
        }
        return {
          questionList: Array.from({ length: totalQuestions }, (_, index) => ({
            id: index + 1,
            question: STUDY_QUESTION,
          })),
          role: {
            study: {
              id: 9001,
              maxCorrectNum,
              beginTime,
            },
          },
        };
      }
      if (cmd === "study_answer") {
        if (
          disconnectAtAnswer !== null &&
          answerCalls.length >= disconnectAtAnswer
        ) {
          this.connected = false;
          throw Object.assign(new Error("连接已断开"), {
            connectionClosed: true,
          });
        }
        answerCalls.push(params);
        if (correctAnswerIndexes.has(answerCalls.length - 1)) {
          maxCorrectNum += 1;
        }
        return {
          role: {
            study: {
              maxCorrectNum,
              beginTime,
            },
          },
        };
      }
      if (cmd === "role_getroleinfo") {
        return {
          role: {
            study: {
              maxCorrectNum,
              beginTime,
            },
          },
        };
      }
      return {};
    },
    send(cmd, params = {}) {
      if (!this.connected) return undefined;
      if (cmd === "study_claimreward") rewardCalls.push(params);
      return rewardCalls.length || 1;
    },
  };
}

const STUDY_TEST_OPTIONS = {
  studyAnswerDelayMs: 0,
  studyRewardDelayMs: 0,
  studySettleDelayMs: 0,
  studyRetryDelayMs: 0,
};

test("batch study waits for every answer and verifies weekly completion", async () => {
  const client = createStudyClient({
    correctAnswerIndexes: new Set(Array.from({ length: 10 }, (_, i) => i)),
  });

  const results = await runNativeBatchTask("batchStudy", client, {
    token: token(),
    task: { options: STUDY_TEST_OPTIONS },
  });

  assert.equal(client.answerCalls.length, 10);
  assert.equal(client.rewardCalls.length, 10);
  assert.equal(results[0].success, true);
  assert.match(results[0].message, /最高答对 10\/10/);
});

test("batch study remains pending when the server reports fewer than 10 correct", async () => {
  const client = createStudyClient({
    correctAnswerIndexes: new Set([0, 1]),
  });

  const results = await runNativeBatchTask("batchStudy", client, {
    token: token(),
    task: { options: STUDY_TEST_OPTIONS },
  });

  assert.equal(client.answerCalls.length, 10);
  assert.equal(client.rewardCalls.length, 0);
  assert.equal(results[0].success, false);
  assert.equal(results[0].status, "warning");
  assert.equal(results[0].deferred, true);
  assert.match(results[0].message, /最高答对 2\/10/);
});

test("batch study fails instead of reporting success after a mid-answer disconnect", async () => {
  const client = createStudyClient({
    correctAnswerIndexes: new Set([0, 1]),
    disconnectAtAnswer: 2,
  });

  await assert.rejects(
    runNativeBatchTask("batchStudy", client, {
      token: token(),
      task: { options: STUDY_TEST_OPTIONS },
    }),
    /连接已断开/,
  );
  assert.equal(client.answerCalls.length, 2);
  assert.equal(client.rewardCalls.length, 0);
});

test("batch study records an unmatched question for periodic review", async () => {
  const recorded = [];
  const client = {
    connected: true,
    async sendWithPromise(cmd) {
      if (cmd === "study_startgame") {
        return {
          questionList: [{ id: 1, question: "题库中没有的新题目？" }],
          role: {
            study: {
              id: 9001,
              maxCorrectNum: 0,
              beginTime: Math.floor(Date.now() / 1000),
            },
          },
        };
      }
      return {};
    },
    send() {
      return 1;
    },
  };

  await assert.rejects(
    runNativeBatchTask("batchStudy", client, {
      token: token(),
      task: { options: STUDY_TEST_OPTIONS },
      source: "nas-manual",
      studyReviewStore: {
        async record(entry) {
          recorded.push(entry);
        },
      },
    }),
    /题目已记录待复核/,
  );
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].question, "题库中没有的新题目？");
  assert.equal(recorded[0].token.id, "account-a");
  assert.equal(recorded[0].source, "nas-manual");
});

test("batch study treats an already completed current-week quiz as a successful skip", async () => {
  const client = {
    connected: true,
    async sendWithPromise(cmd) {
      if (cmd === "study_startgame") {
        return {
          role: {
            study: {
              maxCorrectNum: 10,
              beginTime: Math.floor(Date.now() / 1000),
            },
          },
        };
      }
      return {};
    },
    send() {
      throw new Error("already completed quiz must not send rewards");
    },
  };

  const results = await runNativeBatchTask("batchStudy", client, {
    token: token(),
    task: { options: STUDY_TEST_OPTIONS },
  });

  assert.equal(results[0].success, true);
  assert.equal(results[0].status, "info");
  assert.match(results[0].message, /已经完成/);
});

test("batch study does not accept a previous week's max score as completion", async () => {
  const oldBeginTime = Math.floor(Date.now() / 1000) - 30 * 24 * 60 * 60;
  const client = {
    connected: true,
    async sendWithPromise(cmd) {
      if (cmd === "study_startgame" || cmd === "role_getroleinfo") {
        return {
          role: {
            study: {
              maxCorrectNum: 10,
              beginTime: oldBeginTime,
            },
          },
        };
      }
      return {};
    },
    send() {
      throw new Error("incomplete quiz must not send rewards");
    },
  };

  const results = await runNativeBatchTask("batchStudy", client, {
    token: token(),
    task: { options: STUDY_TEST_OPTIONS },
  });

  assert.equal(results[0].success, false);
  assert.equal(results[0].deferred, true);
  assert.match(results[0].message, /尚未完成/);
});

test("batch study continues until the game reports attempts exhausted", async () => {
  const records = {};
  const retryStore = new StudyRetryStateStore({
    dataStore: {
      async listStudyRetryStates() {
        return { ...records };
      },
      async getStudyRetryState(tokenId) {
        return records[String(tokenId)] || null;
      },
      async saveStudyRetryState(state) {
        records[state.tokenId] = { ...state };
        return { ...state };
      },
    },
  });
  const client = createStudyClient({
    correctAnswerIndexes: new Set([0, 1]),
    gameExhaustAtStart: 4,
  });

  const results = await runNativeBatchTask("batchStudy", client, {
    token: token(),
    task: { options: STUDY_TEST_OPTIONS },
    studyRetryStore: retryStore,
  });

  assert.equal(client.answerCalls.length, 30);
  assert.equal(client.rewardCalls.length, 0);
  assert.equal(results[0].success, false);
  assert.equal(results[0].deferred, true);
  assert.match(results[0].message, /今日答题次数已用完/);
  assert.match(results[0].message, /自动重试/);
  assert.equal(client.startCalls, 4);
  assert.equal(records["account-a"].attemptsToday, 3);
  assert.equal(records["account-a"].status, "waiting-next-day");
});

test("server task picker exposes only active native choices while keeping removed choices executable", () => {
  assert.deepEqual(
    new Set(Object.keys(NATIVE_TASK_CATALOG)),
    new Set(availableTasks.map(({ value }) => value)),
  );
  const definitions = createNativeTaskDefinitions();
  assert.equal(Object.keys(definitions).length, availableTasks.length + 5);
  for (const hiddenKey of [
    "batchbaoku13",
    "batchbaoku45",
    "batchClaimFreeEnergy",
    "batchUseItems",
    "batchMergeItems",
  ]) {
    assert.equal(Object.hasOwn(NATIVE_TASK_CATALOG, hiddenKey), false);
    assert.equal(definitions[hiddenKey].hiddenFromPicker, true);
    assert.equal(typeof definitions[hiddenKey].run, "function");
  }
  for (const retiredKey of ["batchbaoku13", "batchbaoku45"]) {
    assert.equal(definitions[retiredKey].retired, true);
    assert.equal(definitions[retiredKey].hiddenFromPicker, true);
  }
  assert.ok(
    Object.values(definitions).every(
      (definition) =>
        definition.name &&
        definition.group &&
        typeof definition.run === "function",
    ),
  );
  const dreamOption = NATIVE_TASK_CATALOG.batchBuyDreamItems.options[0];
  assert.equal(dreamOption.type, "dream-items");
  assert.ok(Array.isArray(dreamOption.default));
});

test("retired Baoku tasks are safe no-ops and never touch the game client", async () => {
  for (const key of ["batchbaoku13", "batchbaoku45"]) {
    let sends = 0;
    const results = await runNativeBatchTask(
      key,
      {
        async sendWithPromise() {
          sends++;
        },
      },
      { token: token(), task: {} },
    );
    assert.equal(sends, 0);
    assert.equal(results[0].skipped, true);
    assert.match(results[0].message, /咸王宝库玩法已下线/);
  }
});

test("weird tower scheduled task defaults to and caps at 400 climbs", () => {
  const option = NATIVE_TASK_CATALOG.climbWeirdTower.options[0];
  assert.equal(option.default, 400);
  assert.equal(option.max, 400);
});

test("batch box task applies configured type and count", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      return {};
    },
  };
  const results = await runNativeBatchTask("batchOpenBox", client, {
    token: token(),
    task: {
      id: "task-a",
      options: { boxType: 2003, boxCount: 25 },
    },
  });
  assert.deepEqual(
    calls
      .filter(({ cmd }) => cmd === "item_openbox")
      .map(({ params }) => [params.itemId, params.number]),
    [
      [2003, 10],
      [2003, 10],
      [2003, 5],
    ],
  );
  assert.ok(calls.some(({ cmd }) => cmd === "item_batchclaimboxpointreward"));
  assert.match(results[0].message, /25/);
});

test("club monthly store task uses the captured query and purchase protocol", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "legion_storegoodslist") {
        return { buyGoods: { 8: 0, 9: 0, 205: 0 } };
      }
      if (cmd === "legion_storebuygoods") {
        const quantity = Number(params.num) || 1;
        return {
          buyGoods: {
            8: params.id === 8 ? quantity : 0,
            9: params.id === 9 ? quantity : 0,
            205: params.id === 205 ? quantity : 0,
          },
        };
      }
      return {};
    },
  };

  const results = await runNativeBatchTask("clubMonthlyStorePurchase", client, {
    token: token(),
    task: { options: {} },
  });
  assert.deepEqual(
    calls
      .filter(({ cmd }) => cmd === "legion_storebuygoods")
      .map(({ params }) => params),
    [
      { id: 8, num: 0 },
      { id: 9, num: 0 },
      { id: 205, num: 4 },
    ],
  );
  assert.equal(results.length, 3);
  assert.ok(results.every(({ success }) => success));
});

test("club monthly store task uses each account's explicit profile", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "legion_storegoodslist") {
        return { buyGoods: { 8: 0, 9: 0, 205: 0 } };
      }
      if (cmd === "legion_storebuygoods") {
        return {
          buyGoods: { 8: 1, 9: 0, 205: 0 },
        };
      }
      return {};
    },
  };
  const results = await runNativeBatchTask("clubMonthlyStorePurchase", client, {
    token: token(),
    task: {
      options: {
        clubStoreProfilesRequired: true,
        clubStoreProfiles: {
          "account-a": {
            items: [{ goodsId: 8, targetQuantity: 1 }],
          },
        },
      },
    },
  });

  assert.deepEqual(
    calls
      .filter(({ cmd }) => cmd === "legion_storebuygoods")
      .map(({ params }) => params),
    [{ id: 8, num: 0 }],
  );
  assert.equal(results.length, 1);
  assert.match(results[0].message, /白玉购买完成/);
});

test("explicit-profile club task skips accounts without a profile", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      return {};
    },
  };
  const results = await runNativeBatchTask("clubMonthlyStorePurchase", client, {
    token: token(),
    task: {
      options: {
        clubStoreProfilesRequired: true,
        clubStoreProfiles: {},
      },
    },
  });

  assert.deepEqual(calls, []);
  assert.equal(results[0].success, true);
  assert.equal(results[0].status, "info");
  assert.match(results[0].message, /尚未配置/);
});

test("club weekly store task only purchases first-store items", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "legion_storegoodslist") {
        return { buyGoods: { 2: 0, 8: 0 } };
      }
      if (cmd === "legion_storebuygoods") {
        return { buyGoods: { 2: 1, 8: 0 } };
      }
      return {};
    },
  };
  const results = await runNativeBatchTask("clubWeeklyStorePurchase", client, {
    token: token(),
    task: {
      options: {
        clubStoreProfilesRequired: true,
        clubStoreProfiles: {
          "account-a": {
            items: [
              { goodsId: 2, targetQuantity: 1 },
              { goodsId: 8, targetQuantity: 1 },
            ],
          },
        },
      },
    },
  });

  assert.deepEqual(
    calls
      .filter(({ cmd }) => cmd === "legion_storebuygoods")
      .map(({ params }) => params),
    [{ id: 2, num: 0 }],
  );
  assert.equal(results.length, 1);
  assert.equal(results[0].cmd, "clubWeeklyStorePurchase");
});

test("club monthly store task ignores first-store-only profiles", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      return {};
    },
  };
  const results = await runNativeBatchTask("clubMonthlyStorePurchase", client, {
    token: token(),
    task: {
      options: {
        clubStoreProfilesRequired: true,
        clubStoreProfiles: {
          "account-a": {
            items: [{ goodsId: 2, targetQuantity: 1 }],
          },
        },
      },
    },
  });

  assert.deepEqual(calls, []);
  assert.equal(results[0].success, true);
  assert.match(results[0].message, /未配置俱乐部月度商品/);
});

test("weird tower aggregate skips accounts whose module is closed", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd) {
      calls.push(cmd);
      throw new Error("[200160] 模块未开启");
    },
  };
  const results = await runNativeBatchTask("batchUseAndMergeItems", client, {
    token: token(),
    task: { options: {} },
  });
  assert.equal(results[0].success, true);
  assert.equal(results[0].status, "warning");
  assert.match(results[0].message, /模块未开启/);
  assert.deepEqual(calls, ["mergebox_getinfo"]);
});

test("native weird tower tasks honor the server weekly gate per subtask", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd) {
      calls.push(cmd);
      return {};
    },
  };
  const state = calculateWeeklyActivityState(
    new Date("2026-12-18T12:10:00+08:00"),
  );
  const results = await runNativeBatchTask("batchUseAndMergeItems", client, {
    token: token(),
    task: { options: {} },
    weeklyActivityState: state,
  });
  assert.deepEqual(calls, []);
  assert.equal(results[0].success, true);
  assert.equal(results[0].status, "info");
  assert.equal(results[0].skipped, true);
  assert.match(results[0].message, /不是江湖黑市周/);
});

test("weird tower aggregate merges when the board is full and continues", async () => {
  const calls = [];
  let openAttempts = 0;
  let remaining = 1;
  let merged = false;
  let cost = 0;
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "evotower_getinfo") {
        return { evoTower: { lotteryLeftCnt: remaining } };
      }
      if (cmd === "mergebox_getinfo") {
        return {
          mergeBox: {
            freeEnergy: 0,
            costTotalCnt: cost,
            taskMap: {},
            taskClaimMap: {},
            gridMap: merged
              ? {}
              : {
                  1: {
                    1: { gridConfId: 0, gridItemId: 101, isLock: false },
                    2: { gridConfId: 0, gridItemId: 101, isLock: false },
                  },
                },
          },
        };
      }
      if (cmd === "mergebox_openbox") {
        openAttempts += 1;
        if (openAttempts === 1) {
          throw new Error("[12300040] 没有空格子了");
        }
        cost += 1;
        remaining = Math.max(0, remaining - 1);
        return {};
      }
      if (cmd === "mergebox_mergeitem") {
        merged = true;
        return {};
      }
      return {};
    },
  };
  const results = await runNativeBatchTask("batchUseAndMergeItems", client, {
    token: token(),
    task: { options: {} },
  });
  assert.equal(results[0].success, true);
  assert.match(results[0].message, /使用钥匙 1 个/);
  assert.ok(calls.some(({ cmd }) => cmd === "mergebox_mergeitem"));
  assert.ok(calls.some(({ cmd }) => cmd === "mergebox_claimcostprogress"));
});

test("weird tower aggregate stops after three stalled merge rounds", async () => {
  const client = {
    async sendWithPromise(cmd) {
      if (cmd === "evotower_getinfo") {
        return { evoTower: { lotteryLeftCnt: 1 } };
      }
      if (cmd === "mergebox_getinfo") {
        return {
          mergeBox: {
            freeEnergy: 0,
            costTotalCnt: 0,
            taskMap: {},
            taskClaimMap: {},
            gridMap: {},
          },
        };
      }
      if (cmd === "mergebox_openbox") {
        throw new Error("[500000] 开箱失败");
      }
      return {};
    },
  };
  const results = await runNativeBatchTask("batchUseAndMergeItems", client, {
    token: token(),
    task: { options: {} },
  });
  assert.equal(results[0].success, false);
  assert.match(results[0].message, /连续 3 轮/);
});

test("black market sync writes only a verified changed configuration", async () => {
  const calls = [];
  let items = [
    { itemId: 2002, discount: 10 },
    { itemId: 2003, discount: 10 },
  ];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "store_getpurchase") {
        return { purchaseCnt: 2, purchaseItemList: items };
      }
      if (cmd === "store_setpurchase") {
        items = params.purchaseItemList;
        return {};
      }
      return {};
    },
  };
  const results = await runNativeBatchTask("store_syncpurchaseconfig", client, {
    token: token(),
    task: {
      options: { blackMarketPurchaseList: "2002:10,2003:10" },
    },
  });
  assert.equal(
    calls.filter(({ cmd }) => cmd === "store_setpurchase").length,
    0,
  );
  assert.match(results[0].message, /已同步 2 项/);
});

test("redeem-code task sends every configured code once", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      return {};
    },
  };
  const results = await runNativeBatchTask("batchRedeemCodes", client, {
    token: token(),
    task: {
      options: { redeemCodes: "CODE1\nCODE2, CODE1", platformType: "wx" },
    },
  });
  assert.deepEqual(
    calls.map(({ params }) => params.key),
    ["CODE1", "CODE2"],
  );
  assert.ok(calls.every(({ params }) => params.platformType === "wx"));
  assert.match(results[0].message, /成功 2/);
});

test("already-completed club sign-in is treated as a successful skip", async () => {
  const client = {
    async sendWithPromise(cmd) {
      assert.equal(cmd, "legion_signin");
      throw new Error("[2300190] 今天已经签到");
    },
  };
  const results = await runNativeBatchTask("batchclubsign", client, {
    token: token(),
    task: { options: {} },
  });
  assert.equal(results[0].success, true);
  assert.match(results[0].message, /已经签到/);
});

test("scheduled monthly cheering reward task claims and verifies rewards", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "warguess_getguessinfo" && calls.length === 1) {
        return {
          guessLegionList: [
            {
              id: 326051,
              guessId: 1795929946,
              state: 2,
            },
          ],
        };
      }
      if (cmd === "warguess_guessclaim") {
        return {
          reward: [{ type: 3, itemId: 2101, value: 100 }],
        };
      }
      return {
        guessLegionList: [
          {
            id: 326051,
            guessId: 1795929946,
            state: 3,
          },
        ],
      };
    },
  };

  const results = await runNativeBatchTask("warGuessClaimRewards", client, {
    token: token(),
    task: { options: {} },
  });
  assert.deepEqual(calls[1], {
    cmd: "warguess_guessclaim",
    params: { guessId: 1795929946, legionId: 326051 },
  });
  assert.equal(results[0].success, true);
  assert.match(results[0].message, /领取完成 1 项/);
});

test("ten-day gift task uses the captured free-pack command", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      return {};
    },
  };

  const results = await runNativeBatchTask("activity_claimrolluppack", client, {
    token: token(),
    task: { options: {} },
  });

  assert.deepEqual(calls, [
    { cmd: "activity_claimrolluppack", params: { id: 17 } },
  ]);
  assert.equal(results[0].success, true);
  assert.match(results[0].message, /十殿免费礼包领取完成/);
});

test("ten-day gift task treats an already-claimed pack as a successful skip", async () => {
  const client = {
    async sendWithPromise(cmd) {
      assert.equal(cmd, "activity_claimrolluppack");
      throw new Error("[12000116] 今日已领取免费奖励");
    },
  };

  const results = await runNativeBatchTask("activity_claimrolluppack", client, {
    token: token(),
    task: { options: {} },
  });

  assert.equal(results[0].success, true);
  assert.equal(results[0].status, "info");
  assert.match(results[0].message, /今日已经领取/);
});

test("ten-day gift task treats 200020 as a non-failing warning", async () => {
  const client = {
    async sendWithPromise(cmd) {
      assert.equal(cmd, "activity_claimrolluppack");
      throw new Error("[200020] 出了点小问题，请尝试重启游戏解决～");
    },
  };

  const results = await runNativeBatchTask("activity_claimrolluppack", client, {
    token: token(),
    task: { options: {} },
  });

  assert.equal(results[0].success, true);
  assert.equal(results[0].status, "warning");
  assert.match(results[0].message, /200020/);
  assert.match(results[0].message, /可能已经领取/);
});

test("weekly gift task uses the recruit-week free-goods parameters", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "activity_get") {
        return {
          activity: {
            activity: [{ id: 6, type: 4 }],
            myStoreInfo: { 6: { complete: { 0: 0 } } },
          },
        };
      }
      return {};
    },
  };

  const results = await runNativeBatchTask("activity_buystoregoods", client, {
    token: token(),
    task: { options: {} },
  });

  assert.deepEqual(calls, [
    { cmd: "activity_get", params: {} },
    {
      cmd: "activity_buystoregoods",
      params: { activityId: 6, goodsIndex: 0, buyNum: 1 },
    },
  ]);
  assert.equal(results[0].success, true);
  assert.match(results[0].message, /招募周免费礼包.*招募周限时商店/);
});

test("weekly gift task treats an already-claimed recruit gift as a successful skip", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "activity_get") {
        return {
          activity: {
            activity: [{ id: 6, type: 4 }],
            myStoreInfo: { 6: { complete: { 0: 1 } } },
          },
        };
      }
      throw new Error("activity_buystoregoods should not be sent");
    },
  };

  const results = await runNativeBatchTask("activity_buystoregoods", client, {
    token: token(),
    task: { options: {} },
  });

  assert.equal(results[0].success, true);
  assert.equal(results[0].status, "info");
  assert.match(results[0].message, /本周已经领取/);
  assert.deepEqual(calls, [{ cmd: "activity_get", params: {} }]);
});

test("weekly gift task skips an inactive weekly store", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "activity_get") {
        return {
          activity: {
            activity: [{ id: 6, type: 5 }],
            myStoreInfo: { 6: { complete: { 0: 0 } } },
          },
        };
      }
      throw new Error("activity_buystoregoods should not be sent");
    },
  };

  const results = await runNativeBatchTask("activity_buystoregoods", client, {
    token: token(),
    task: { options: {} },
  });

  assert.equal(results[0].success, true);
  assert.equal(results[0].status, "info");
  assert.match(results[0].message, /当前限时商店活动未开放/);
  assert.deepEqual(calls, [{ cmd: "activity_get", params: {} }]);
});

test("weekly gift task reads box-week state from decoded Map fields", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "activity_get") {
        return {
          _data: {
            activity: {
              activity: [
                { id: 2, type: 2, name: "宝箱达标" },
                { id: 7, type: 4, name: "限时商店" },
              ],
              myStoreInfo: new Map([[7, { complete: new Map([[0, 0]]) }]]),
            },
          },
        };
      }
      return {};
    },
  };

  const results = await runNativeBatchTask("activity_buystoregoods", client, {
    token: token(),
    task: { options: {} },
  });

  assert.deepEqual(calls, [
    { cmd: "activity_get", params: {} },
    {
      cmd: "activity_buystoregoods",
      params: { activityId: 7, goodsIndex: 0, buyNum: 1 },
    },
  ]);
  assert.equal(results[0].success, true);
  assert.match(results[0].message, /宝箱周免费礼包.*宝箱周限时商店/);
});

test("weekly gift task claims both black-market free gifts", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "activity_get") {
        return {
          _data: {
            activity: {
              activity: [
                { id: 11, type: 12, name: "金砖达标" },
                { id: 9, type: 4, name: "江湖黑市" },
                { id: 5, type: 4, name: "金砖商店" },
              ],
              myStoreInfo: new Map([
                [9, { complete: new Map([[0, 0]]) }],
                [5, { complete: new Map([[0, 0]]) }],
              ]),
            },
          },
        };
      }
      return {};
    },
  };

  const results = await runNativeBatchTask("activity_buystoregoods", client, {
    token: token(),
    task: { options: {} },
  });

  assert.deepEqual(calls, [
    { cmd: "activity_get", params: {} },
    {
      cmd: "activity_buystoregoods",
      params: { activityId: 9, goodsIndex: 0, buyNum: 1 },
    },
    {
      cmd: "activity_buystoregoods",
      params: { activityId: 5, goodsIndex: 0, buyNum: 1 },
    },
  ]);
  assert.equal(results[0].success, true);
  assert.match(results[0].message, /已领取：江湖黑市、金砖商店/);
});

test("weekly gift task claims only the remaining black-market gift", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "activity_get") {
        return {
          activity: {
            activity: [
              { id: 9, type: 4, name: "江湖黑市" },
              { id: 5, type: 4, name: "金砖商店" },
            ],
            myStoreInfo: {
              9: { complete: { 0: 1 } },
              5: { complete: { 0: 0 } },
            },
          },
        };
      }
      return {};
    },
  };

  const results = await runNativeBatchTask("activity_buystoregoods", client, {
    token: token(),
    task: { options: {} },
  });

  assert.deepEqual(calls, [
    { cmd: "activity_get", params: {} },
    {
      cmd: "activity_buystoregoods",
      params: { activityId: 5, goodsIndex: 0, buyNum: 1 },
    },
  ]);
  assert.match(results[0].message, /已领取：金砖商店/);
  assert.match(results[0].message, /已跳过：江湖黑市/);
});

test("gold store alone does not identify black-market week", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "activity_get") {
        return {
          activity: {
            activity: [{ id: 5, type: 4, name: "金砖商店" }],
            myStoreInfo: { 5: { complete: { 0: 0 } } },
          },
        };
      }
      throw new Error("activity_buystoregoods should not be sent");
    },
  };

  const results = await runNativeBatchTask("activity_buystoregoods", client, {
    token: token(),
    task: { options: {} },
  });

  assert.equal(results[0].success, true);
  assert.equal(results[0].status, "info");
  assert.match(results[0].message, /尚未配置/);
  assert.deepEqual(calls, [{ cmd: "activity_get", params: {} }]);
});

test("weekly gift task skips a weekly store without a captured protocol", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "activity_get") {
        return {
          activity: {
            activity: [{ id: 99, type: 4, name: "江湖黑市" }],
            myStoreInfo: {},
          },
        };
      }
      throw new Error("activity_buystoregoods should not be sent");
    },
  };

  const results = await runNativeBatchTask("activity_buystoregoods", client, {
    token: token(),
    task: { options: {} },
  });

  assert.equal(results[0].success, true);
  assert.equal(results[0].status, "info");
  assert.match(results[0].message, /尚未配置/);
  assert.deepEqual(calls, [{ cmd: "activity_get", params: {} }]);
});

test("weekly gift 1100010 is a non-failing warning", async () => {
  const client = {
    async sendWithPromise(cmd) {
      if (cmd === "activity_get") {
        return {
          activity: {
            activity: [{ id: 6, type: 4 }],
            myStoreInfo: { 6: { complete: { 0: 0 } } },
          },
        };
      }
      assert.equal(cmd, "activity_buystoregoods");
      throw new Error("[1100010] 本周限购奖励已领取");
    },
  };

  const results = await runNativeBatchTask("activity_buystoregoods", client, {
    token: token(),
    task: { options: {} },
  });

  assert.equal(results[0].success, true);
  assert.equal(results[0].status, "warning");
  assert.match(results[0].message, /本周已经领取/);
});

test("legacy claim starts collection and defers until the first reward matures", async () => {
  const serverTime = 1_800_000_000_000;
  const calls = [];
  const client = {
    get serverTime() {
      return serverTime;
    },
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "legacy_getinfo") {
        return { roleLegacy: { hangUpBeginTime: 0 } };
      }
      if (cmd === "legacy_beginhangup") {
        return { roleLegacy: { hangUpBeginTime: serverTime } };
      }
      return {};
    },
  };

  const result = await claimLegacyHangUp(client, {
    minCollectMs: 60_000,
    firstRewardMs: 300_000,
    settleMs: 1_500,
    deferUntilReady: true,
    now: () => serverTime,
  });

  assert.deepEqual(
    calls.map(({ cmd }) => cmd),
    ["legacy_getinfo", "legacy_beginhangup"],
  );
  assert.equal(result.startedNow, true);
  assert.equal(result.deferred, true);
  assert.equal(result.waitMs, 301_500);
});

test("legacy claim skips the wait when collection is already mature", async () => {
  const serverTime = 1_800_000_000_000;
  const calls = [];
  const client = {
    serverTime,
    async sendWithPromise(cmd) {
      calls.push(cmd);
      if (cmd === "legacy_getinfo") {
        return { roleLegacy: { hangUpBeginTime: serverTime - 400_000 } };
      }
      return {};
    },
  };

  const result = await claimLegacyHangUp(client, {
    firstRewardMs: 300_000,
    wait: async () => {
      throw new Error("should not wait");
    },
    now: () => serverTime,
  });

  assert.deepEqual(calls, ["legacy_getinfo", "legacy_claimhangup"]);
  assert.equal(result.startedNow, false);
  assert.equal(result.deferred, false);
  assert.equal(result.waitMs, 0);
});

test("legacy claim defers an account that was started too recently", async () => {
  const serverTime = 1_800_000_000_000;
  const client = {
    serverTime,
    async sendWithPromise(cmd) {
      if (cmd === "legacy_getinfo") {
        return {
          roleLegacy: {
            hangUpBeginTime: serverTime - 120_000,
            produceItemCnt: 0,
          },
        };
      }
      throw new Error(`unexpected command: ${cmd}`);
    },
  };

  const result = await claimLegacyHangUp(client, {
    firstRewardMs: 300_000,
    settleMs: 1_500,
    deferUntilReady: true,
    now: () => serverTime,
  });

  assert.equal(result.startedNow, false);
  assert.equal(result.deferred, true);
  assert.equal(result.waitMs, 181_500);
});

test("legacy claim treats the short-term repeat-claim guard as already handled", async () => {
  const serverTime = 1_800_000_000_000;
  const client = {
    serverTime,
    async sendWithPromise(cmd) {
      if (cmd === "legacy_getinfo") {
        return {
          roleLegacy: {
            hangUpBeginTime: serverTime - 400_000,
            produceItemCnt: 1,
          },
        };
      }
      if (cmd === "legacy_claimhangup") {
        throw new Error("[12400000] 挂机奖励领取过于频繁");
      }
      throw new Error(`unexpected command: ${cmd}`);
    },
  };

  const result = await claimLegacyHangUp(client, {
    deferUntilReady: true,
    now: () => serverTime,
  });

  assert.equal(result.rateLimited, true);
  assert.equal(result.deferred, false);
});

test("arena task uses each account's own formation setting", async () => {
  const calls = [];
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "role_getroleinfo") {
        return { role: { items: { 1007: { quantity: 1 } } } };
      }
      if (cmd === "presetteam_getinfo") {
        return { presetTeamInfo: { useTeamId: 2 } };
      }
      if (cmd === "arena_getareatarget") {
        return { targets: [{ roleId: 9001 }] };
      }
      return {};
    },
  };
  await runNativeBatchTask("batcharenafight", client, {
    token: {
      ...token(),
      daily_settings: { arenaFormation: 4 },
    },
    task: {
      options: { arenaFormation: 1 },
    },
  });
  assert.deepEqual(
    calls
      .filter(({ cmd }) => cmd === "presetteam_saveteam")
      .map(({ params }) => params.teamId),
    [4, 2],
  );
});

test("monthly arena top-up converges after losses with shrinking batches", async () => {
  const progress = [230, 236, 238, 239, 240];
  let progressReads = 0;
  let tickets = 20;
  let fights = 0;
  const client = {
    async sendWithPromise(cmd) {
      if (cmd === "activity_get") {
        const value = progress[Math.min(progressReads, progress.length - 1)];
        progressReads += 1;
        return { activity: { myArenaInfo: { num: value } } };
      }
      if (cmd === "role_getroleinfo") {
        return { role: { items: { 1007: { quantity: tickets } } } };
      }
      if (cmd === "presetteam_getinfo") {
        return { presetTeamInfo: { useTeamId: 1 } };
      }
      if (cmd === "arena_getareatarget") {
        return { targets: [{ roleId: 9001 }] };
      }
      if (cmd === "fight_startareaarena") {
        fights += 1;
        tickets -= 1;
      }
      return {};
    },
  };

  const [result] = await runNativeBatchTask("batchTopUpArena", client, {
    token: token(),
    task: { options: {} },
    now: () => new Date("2026-11-30T04:00:00.000Z"),
    wait: async () => {},
  });

  assert.equal(fights, 9);
  assert.equal(progressReads, 5);
  assert.equal(result.success, true);
  assert.match(result.message, /4 批 \/ 战斗 9 次/);
  assert.match(result.message, /进度 240\/240/);
});

test("monthly arena top-up stops its first batch once all wins reach target", async () => {
  const progress = [230, 240];
  let progressReads = 0;
  let fights = 0;
  const client = {
    async sendWithPromise(cmd) {
      if (cmd === "activity_get") {
        const value = progress[Math.min(progressReads, progress.length - 1)];
        progressReads += 1;
        return { activity: { myArenaInfo: { num: value } } };
      }
      if (cmd === "role_getroleinfo") {
        return { role: { items: { 1007: { quantity: 20 } } } };
      }
      if (cmd === "presetteam_getinfo") {
        return { presetTeamInfo: { useTeamId: 1 } };
      }
      if (cmd === "arena_getareatarget") {
        return { targets: [{ roleId: 9001 }] };
      }
      if (cmd === "fight_startareaarena") fights += 1;
      return {};
    },
  };

  const [result] = await runNativeBatchTask("batchTopUpArena", client, {
    token: token(),
    task: { options: {} },
    now: () => new Date("2026-11-30T04:00:00.000Z"),
    wait: async () => {},
  });

  assert.equal(fights, 5);
  assert.equal(progressReads, 2);
  assert.equal(result.success, true);
});

test("monthly arena top-up reports failure when tickets end below target", async () => {
  const progress = [238, 239];
  let progressReads = 0;
  let fights = 0;
  const client = {
    async sendWithPromise(cmd) {
      if (cmd === "activity_get") {
        const value = progress[Math.min(progressReads, progress.length - 1)];
        progressReads += 1;
        return { activity: { myArenaInfo: { num: value } } };
      }
      if (cmd === "role_getroleinfo") {
        return {
          role: { items: { 1007: { quantity: fights === 0 ? 1 : 0 } } },
        };
      }
      if (cmd === "presetteam_getinfo") {
        return { presetTeamInfo: { useTeamId: 1 } };
      }
      if (cmd === "arena_getareatarget") {
        return { targets: [{ roleId: 9001 }] };
      }
      if (cmd === "fight_startareaarena") fights += 1;
      return {};
    },
  };

  const [result] = await runNativeBatchTask("batchTopUpArena", client, {
    token: token(),
    task: { options: {} },
    now: () => new Date("2026-11-30T04:00:00.000Z"),
    wait: async () => {},
  });

  assert.equal(fights, 1);
  assert.equal(result.success, false);
  assert.equal(result.status, "warning");
  assert.match(result.message, /未补齐/);
  assert.match(result.message, /门票不足/);
});

test("monthly arena top-up does not replay a battle when progress cannot be confirmed", async () => {
  let progressReads = 0;
  let fights = 0;
  const client = {
    async sendWithPromise(cmd) {
      if (cmd === "activity_get") {
        progressReads += 1;
        if (progressReads === 1) {
          return { activity: { myArenaInfo: { num: 239 } } };
        }
        throw new Error("activity unavailable");
      }
      if (cmd === "role_getroleinfo") {
        return { role: { items: { 1007: { quantity: 5 } } } };
      }
      if (cmd === "presetteam_getinfo") {
        return { presetTeamInfo: { useTeamId: 1 } };
      }
      if (cmd === "arena_getareatarget") {
        return { targets: [{ roleId: 9001 }] };
      }
      if (cmd === "fight_startareaarena") fights += 1;
      return {};
    },
  };

  const [result] = await runNativeBatchTask("batchTopUpArena", client, {
    token: token(),
    task: { options: {} },
    now: () => new Date("2026-11-30T04:00:00.000Z"),
    wait: async () => {},
  });

  assert.equal(fights, 1);
  assert.equal(result.success, false);
  assert.match(result.message, /无法确认进度/);
  assert.match(result.message, /不自动重放/);
});

test("scheduled charm task uses its own layer selection and target counts", async () => {
  const calls = [];
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  let love = 1000;
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "role_getroleinfo") {
        return { role: { roleId: 101, serverId: 9 } };
      }
      if (cmd === "nightmare_getroleinfo") {
        return {
          nightMareData: {
            roleId: 101,
            love,
            charmData: { ...counts },
          },
        };
      }
      if (cmd === "nightmare_getcharm") {
        return { charmLeftNumMap: { 2: 10, 6: 10 } };
      }
      if (cmd === "nightmare_buycharm") {
        counts[params.charmId] += 1;
        love -= 40;
        return {
          success: true,
          num: counts[params.charmId],
          love,
        };
      }
      return {};
    },
  };

  const results = await runNativeBatchTask("nightmareCharmPurchase", client, {
    token: token(),
    task: {
      options: {
        charmLayers: [6],
        charmTargets: { 2: 9, 6: 2 },
        nightmare: {
          charm: {
            targets: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 },
          },
        },
      },
    },
  });

  assert.deepEqual(
    calls
      .filter(({ cmd }) => cmd === "nightmare_buycharm")
      .map(({ params }) => params.charmId),
    [6, 6],
  );
  assert.equal(results[0].status, "success");
  assert.deepEqual(results[0].missing, []);
});

test("scheduled ten-hall lottery claims bells and uses free compass chances", async () => {
  const calls = [];
  let chanceCount = 1;
  let bookScore = 4;
  const client = {
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "nightmare_getroleinfo") {
        return {
          weekAward: {
            maxLevel: 8,
            levelReward: Object.fromEntries(
              [1, 2, 3, 4, 5, 6, 7, 8].map((level) => [String(level), 1]),
            ),
            turntableCnt: 0,
            turntableLeftCnt: chanceCount,
          },
          nightMareData: {
            roleId: 257709231,
            bookScore,
            turnRewardTime: 0,
          },
        };
      }
      if (cmd === "nightmare_clickturntable") {
        chanceCount -= 1;
        bookScore += 1;
        return {
          weekAward: {
            maxLevel: 8,
            levelReward: {},
            turntableCnt: 1,
            turntableLeftCnt: chanceCount,
          },
          nightMareData: {
            roleId: 257709231,
            bookScore,
            turnRewardTime: 0,
          },
          reward: [{ type: 3, itemId: 1023, value: 5 }],
          confIdList: [1],
        };
      }
      return {};
    },
  };

  const results = await runNativeBatchTask("nightmareAutoLottery", client, {
    token: { id: "account-a", name: "德凯撒-0-257709231" },
    task: {
      options: {
        nightmare: { lottery: { enabled: true, maxDraws: 1 } },
      },
    },
  });

  assert.equal(results[0].success, true);
  assert.match(results[0].message, /实际寻宝 1/);
  assert.equal(
    calls.filter(({ cmd }) => cmd === "nightmare_clickturntable").length,
    1,
  );
  assert.equal(chanceCount, 0);
});
