import assert from "node:assert/strict";
import test from "node:test";
import {
  extractNightmareLotteryState,
  runNightmareLottery,
} from "../render-backend/lib/nightmareLottery.js";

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
    server.calls.filter(
      (cmd) => cmd === "nightmare_claimturnrewardtimes",
    ).length,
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
  assert.ok(
    server.calls.every((cmd) => cmd === "nightmare_getroleinfo"),
  );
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
