import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  extractNightmareLotteryState,
  runNightmareLottery,
  runNightmareLotteryAccounts,
} from "../render-backend/lib/nightmareLottery.js";

const server = await readFile(
  new URL("../render-backend/server.js", import.meta.url),
  "utf8",
);

function createLotteryServer({
  bookScore = 9,
  turnRewardTime = 5,
  claimedLevels = 0,
  drawsLeft = 0,
} = {}) {
  let score = bookScore;
  let turnMilestone = turnRewardTime;
  let chanceCount = drawsLeft;
  const claimed = new Set(
    Array.from({ length: claimedLevels }, (_, index) => String(index + 1)),
  );
  const calls = [];

  function response(extra = {}) {
    return {
      weekAward: {
        maxLevel: 8,
        levelReward: Object.fromEntries(
          [...claimed].map((level) => [level, 1]),
        ),
        turntableCnt: 0,
        turntableLeftCnt: chanceCount,
      },
      nightMareData: {
        roleId: 257709231,
        bookScore: score,
        turnRewardTime: turnMilestone,
      },
      ...extra,
    };
  }

  const send = async (cmd) => {
    calls.push(cmd);
    if (cmd === "nightmare_getroleinfo") return response();
    if (cmd === "nightmare_claimweekreward") {
      for (let level = 1; level <= 8; level += 1) {
        claimed.add(String(level));
      }
      chanceCount += 8;
      return response({
        reward: [{ type: 3, itemId: 1037, value: 5 }],
        rewardLevelList: [1, 2, 3, 4, 5, 6, 7, 8],
      });
    }
    if (cmd === "nightmare_clickturntable") {
      chanceCount -= 1;
      score += 1;
      const payload = response({
        reward: [{ type: 3, itemId: 1023, value: 5 }],
        confIdList: [1],
      });
      delete payload.nightMareData.turnRewardTime;
      return payload;
    }
    if (cmd === "nightmare_claimturnrewardtimes") {
      chanceCount += 1;
      turnMilestone += 5;
      return response();
    }
    throw new Error(`unexpected command: ${cmd}`);
  };

  return {
    calls,
    send,
    get score() {
      return score;
    },
    get chanceCount() {
      return chanceCount;
    },
  };
}

test("ten-hall lottery claims all bells and every five-draw bonus", async () => {
  const server = createLotteryServer();
  const result = await runNightmareLottery(server.send, {
    roleId: 257709231,
    expectedRoleId: 257709231,
    delayMs: 0,
  });

  assert.equal(result.success, true);
  assert.equal(result.claimedLevels, 8);
  assert.equal(result.bonusChances, 2);
  assert.equal(result.draws, 10);
  assert.equal(result.state.drawsLeft, 0);
  assert.equal(
    server.calls.filter((cmd) => cmd === "nightmare_clickturntable").length,
    10,
  );
  assert.equal(
    server.calls.filter((cmd) => cmd === "nightmare_claimturnrewardtimes")
      .length,
    2,
  );
});

test("ten-hall lottery does not write when there are no chances", async () => {
  const server = createLotteryServer({ claimedLevels: 8 });
  const result = await runNightmareLottery(server.send, {
    roleId: 257709231,
    delayMs: 0,
  });

  assert.equal(result.success, true);
  assert.equal(result.draws, 0);
  assert.ok(server.calls.every((cmd) => cmd === "nightmare_getroleinfo"));
});

test("uncertain draw result is verified instead of being sent again", async () => {
  const server = createLotteryServer({ claimedLevels: 8, drawsLeft: 1 });
  let drawSent = false;
  const send = async (cmd, params, timeout) => {
    if (cmd === "nightmare_clickturntable") {
      if (!drawSent) {
        drawSent = true;
        await server.send(cmd);
        throw new Error("request timeout");
      }
    }
    return server.send(cmd, params, timeout);
  };

  const result = await runNightmareLottery(send, {
    roleId: 257709231,
    maxDraws: 1,
    delayMs: 0,
  });

  assert.equal(result.status, "warning");
  assert.equal(result.draws, 1);
  assert.equal(
    server.calls.filter((cmd) => cmd === "nightmare_clickturntable").length,
    1,
  );
  assert.match(result.warning, /结果曾不确定/);
});

test("rate-limited first draw is marked retryable without consuming a chance", async () => {
  const server = createLotteryServer({ claimedLevels: 0 });
  let rateLimited = false;
  const send = async (cmd, params, timeout) => {
    if (cmd === "nightmare_clickturntable" && !rateLimited) {
      rateLimited = true;
      throw Object.assign(new Error("[400340] 操作过快，请稍后重试"), {
        code: 400340,
      });
    }
    return server.send(cmd, params, timeout);
  };

  const result = await runNightmareLottery(send, {
    roleId: 257709231,
    delayMs: 0,
  });

  assert.equal(result.success, false);
  assert.equal(result.retryable, true);
  assert.equal(result.draws, 0);
  assert.equal(result.state.drawsLeft, 8);
  assert.equal(server.chanceCount, 8);
  assert.match(result.warning, /限流/);
});

test("rate-limited five-draw bonus keeps the chance pending for a later round", async () => {
  const server = createLotteryServer({
    bookScore: 10,
    claimedLevels: 8,
    drawsLeft: 1,
  });
  const send = async (cmd, params, timeout) => {
    if (cmd === "nightmare_claimturnrewardtimes") {
      throw Object.assign(new Error("[400340] 操作过快，请稍后重试"), {
        code: 400340,
      });
    }
    return server.send(cmd, params, timeout);
  };

  const result = await runNightmareLottery(send, {
    roleId: 257709231,
    maxDraws: 1,
    delayMs: 0,
  });

  assert.equal(result.retryable, true);
  assert.equal(result.bonusChances, 0);
  assert.equal(result.draws, 0);
  assert.equal(result.state.drawsLeft, 1);
});

test("failed lottery accounts retry only after every other account finishes", async () => {
  const events = [];
  const attempts = new Map();
  const accounts = [
    { id: "a", name: "账号A" },
    { id: "b", name: "账号B" },
    { id: "c", name: "账号C" },
  ];
  const results = await runNightmareLotteryAccounts({
    accounts,
    retryDelayMs: 1_000,
    maxRounds: 3,
    sleep: async (ms) => events.push(`sleep:${ms}`),
    onRetry: ({ accounts: retryAccounts, round }) =>
      events.push(
        `retry:${round}:${retryAccounts.map((item) => item.id).join(",")}`,
      ),
    runAccount: async (account) => {
      events.push(`run:${account.id}`);
      const count = (attempts.get(account.id) || 0) + 1;
      attempts.set(account.id, count);
      if (account.id === "b" && count === 1) {
        return {
          success: false,
          status: "warning",
          warning: "服务器限流",
          retryable: true,
          claimedLevels: 8,
          bonusChances: 0,
          draws: 0,
          rewards: [],
        };
      }
      return {
        success: true,
        status: "success",
        warning: null,
        retryable: false,
        claimedLevels: 0,
        bonusChances: 0,
        draws: 8,
        rewards: [],
      };
    },
  });

  assert.deepEqual(events, [
    "run:a",
    "run:b",
    "run:c",
    "retry:1:b",
    "sleep:1000",
    "run:b",
  ]);
  assert.deepEqual(
    results.map((result) => [result.tokenId, result.success, result.attempts]),
    [
      ["a", true, 1],
      ["b", true, 2],
      ["c", true, 1],
    ],
  );
  assert.equal(results[1].claimedLevels, 8);
  assert.equal(results[1].draws, 8);
});

test("ten-hall lottery rejects a different live role", async () => {
  const server = createLotteryServer({ claimedLevels: 8 });
  await assert.rejects(
    () =>
      runNightmareLottery(server.send, {
        roleId: 257709231,
        expectedRoleId: 105554675,
      }),
    /角色不匹配/,
  );
});

test("ten-hall lottery state reads current week chances and progress", () => {
  const state = extractNightmareLotteryState({
    weekAward: {
      maxLevel: 8,
      levelReward: { 1: 1, 2: 1 },
      turntableCnt: 2,
      turntableLeftCnt: 7,
    },
    nightMareData: {
      roleId: 257709231,
      bookScore: 12,
      turnRewardTime: 5,
    },
  });
  assert.deepEqual(state, {
    roleId: 257709231,
    bookScore: 12,
    turnRewardTime: 5,
    fiveDrawProgress: 7,
    maxLevel: 8,
    claimedLevels: [1, 2],
    claimedLevelCount: 2,
    drawCount: 2,
    drawsLeft: 7,
  });
});

test("server batches rate-limited lottery accounts for delayed retry", () => {
  assert.match(server, /runNightmareLotteryAccounts\(/);
  assert.match(server, /taskType: "nightmareAutoLotteryRetry"/);
  assert.match(server, /因服务器限流待重试/);
  assert.match(server, /batch\.lotteryCompletedAt && !batch\.lotteryErrors/);
  assert.match(server, /上次仍有失败账号，继续读取账号状态并补跑/);
});
