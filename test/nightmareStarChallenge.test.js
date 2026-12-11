import assert from "node:assert/strict";
import test from "node:test";
import {
  extractNightmareStarEligibility,
  extractNightmareStarPresetTeams,
  extractNightmareStarState,
  getNightmareStarAccountIds,
  nightmareStarPresetTeamType,
  pendingStarMilestones,
  runNightmareStarChallenge,
  starMilestonesForTotal,
} from "../render-backend/lib/nightmareStarChallenge.js";

function createStarServer({
  eligible = true,
  starsPerBoss = 1,
  baseCounts = {},
  startBossFailure = null,
  maxLevel = eligible ? 8 : 7,
} = {}) {
  const starFightCntMap = { ...baseCounts };
  const privilegeStarFightCntMap = {};
  const starBossCompleteMap = {};
  const starRewardsClaimedMap = {};
  const hasKeyCntMap = {};
  const calls = [];
  const startBossCalls = [];
  let startBossFailureCount = 0;

  const presets = Object.fromEntries(
    Array.from({ length: 8 }, (_, index) => {
      const teamType = 101 + index;
      return [
        teamType,
        {
          teamInfo: {
            0: { heroId: 120 + index },
          },
          weapon: { weaponId: 8 },
          petUId: `pet-${teamType}`,
        },
      ];
    }),
  );

  function starState() {
    return {
      roleNMExt: {
        param: 0,
        starResetTime: 1796572800,
        starFightCntMap: { ...starFightCntMap },
        privilegeStarFightCntMap: { ...privilegeStarFightCntMap },
        starBossCompleteMap: JSON.parse(JSON.stringify(starBossCompleteMap)),
        starRewardsClaimedMap: { ...starRewardsClaimedMap },
        hasKeyCntMap: { ...hasKeyCntMap },
        weekAward: {},
      },
    };
  }

  async function send(cmd, params = {}) {
    calls.push({ cmd, params });
    if (cmd === "nmext_getinfo") return starState();
    if (cmd === "nightmare_getroleinfo") {
      return {
        nightMareData: { roleId: 101336362 },
        weekAward: {
          20261207: {
            maxLevel,
          },
        },
      };
    }
    if (cmd === "presetteam_typegetinfo") {
      return {
        presetTeamMap: presets,
      };
    }
    if (cmd === "role_getroleinfo") {
      return {
        role: {
          battleTeam: { 0: { heroId: 120 } },
          lordWeaponId: 8,
          petData: { petUId: "pet-current" },
        },
      };
    }
    if (cmd === "nmext_startboss") {
      startBossCalls.push(params);
      startBossFailureCount += 1;
      if (
        startBossFailure &&
        startBossFailureCount <= (startBossFailure.times || 1)
      ) {
        throw startBossFailure.error;
      }
      const bossId = Number(params.bossId);
      starFightCntMap[bossId] = (Number(starFightCntMap[bossId]) || 0) + 1;
      const stars = Array.isArray(starsPerBoss)
        ? Number(starsPerBoss[bossId - 1] || 0)
        : Number(starsPerBoss || 0);
      starBossCompleteMap[bossId] = Object.fromEntries(
        Array.from({ length: stars }, (_, index) => [index, true]),
      );
      return {
        isWin: true,
        nowStarIdxList: Array.from({ length: stars }, (_, index) => index),
        roleNMExt: {},
        battleData: { version: 240526 },
      };
    }
    if (cmd === "nmext_claimstarreward") {
      const state = extractNightmareStarState(starState());
      const pending = pendingStarMilestones(state)[0];
      if (!pending) throw new Error("没有可领取奖励");
      starRewardsClaimedMap[pending.id] = true;
      const itemId =
        pending.currency === "copper"
          ? 36997
          : pending.currency === "silver"
            ? 36998
            : 36999;
      hasKeyCntMap[itemId] =
        (Number(hasKeyCntMap[itemId]) || 0) + pending.amount;
      return {
        reward: [{ type: 57, itemId, value: pending.amount }],
        roleNMExt: {
          starRewardsClaimedMap: { [pending.id]: true },
          hasKeyCntMap: { [itemId]: hasKeyCntMap[itemId] },
        },
      };
    }
    if (cmd === "nmext_drawturntable") {
      const itemId = Number(params.itemId);
      if (!(Number(hasKeyCntMap[itemId]) > 0)) {
        const error = new Error("美梦枕头不足");
        error.code = 7100110;
        throw error;
      }
      hasKeyCntMap[itemId] -= 1;
      return {
        reward: [{ type: 3, itemId: 10002, value: 100 }],
        confIdList: [1],
        roleNMExt: {
          hasKeyCntMap: { [itemId]: hasKeyCntMap[itemId] },
        },
      };
    }
    throw new Error(`unexpected command: ${cmd}`);
  }

  return {
    calls,
    send,
    startBossCalls,
    get starFightCntMap() {
      return starFightCntMap;
    },
    get starBossCompleteMap() {
      return starBossCompleteMap;
    },
  };
}

const options = {
  expectedRoleId: 101336362,
  roleId: 101336362,
  now: new Date("2026-12-07T02:00:00.000Z"),
  delayMs: 0,
  sleep: async () => {},
};

test("star state counts three conditions per layer and weekly currencies", () => {
  const state = extractNightmareStarState({
    roleNMExt: {
      starResetTime: 1796572800,
      starFightCntMap: { 1: 1, 2: 2 },
      privilegeStarFightCntMap: { 2: 1 },
      starBossCompleteMap: {
        1: { 0: true, 1: true, 2: false },
        2: { 0: true },
      },
      starRewardsClaimedMap: { 1: true, 2: false },
      hasKeyCntMap: { 36997: 3, 36998: 2, 36999: 1 },
    },
  });
  assert.equal(state.totalStars, 3);
  assert.equal(state.layers[1].stars, 2);
  assert.equal(state.layers[2].attemptedCount, 3);
  assert.deepEqual(state.claimedMilestoneIds, [1]);
  assert.deepEqual(state.items, {
    36997: 3,
    36998: 2,
    36999: 1,
  });
  assert.equal(state.resetAt, "2026-12-06T16:00:00.000Z");
});

test("star milestones and preset types follow the confirmed eight-layer rules", () => {
  assert.deepEqual(
    starMilestonesForTotal(10).map((entry) => entry.id),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(
    starMilestonesForTotal(24).map((entry) => [
      entry.totalStars,
      entry.currency,
      entry.amount,
    ]),
    [
      [2, "copper", 1],
      [4, "copper", 1],
      [6, "copper", 1],
      [8, "silver", 1],
      [10, "copper", 2],
      [12, "silver", 1],
      [15, "gold", 1],
      [18, "silver", 2],
      [21, "gold", 1],
      [24, "gold", 1],
    ],
  );
  assert.deepEqual(
    Array.from({ length: 8 }, (_, index) =>
      nightmareStarPresetTeamType(index + 1),
    ),
    [101, 102, 103, 104, 105, 106, 107, 108],
  );
});

test("star eligibility is checked against the current Shanghai week", () => {
  assert.deepEqual(
    extractNightmareStarEligibility(
      {
        weekAward: {
          20261207: { maxLevel: 8 },
        },
      },
      { now: options.now },
    ),
    {
      eligible: true,
      maxLevel: 8,
      weekKey: "2026-12-07",
    },
  );
  assert.equal(
    extractNightmareStarEligibility(
      { weekAward: { 20261207: { maxLevel: 7 } } },
      { now: options.now },
    ).eligible,
    false,
  );
  assert.deepEqual(
    extractNightmareStarEligibility(
      {
        weekAward: {
          maxLevel: 8,
          levelReward: { 1: 1, 8: 1 },
        },
      },
      { now: options.now },
    ),
    {
      eligible: true,
      maxLevel: 8,
      weekKey: "2026-12-07",
    },
  );
});

test("star presets map each layer team type to battleTeam, weapon and pet", () => {
  const presets = extractNightmareStarPresetTeams({
    presetTeamMap: {
      101: {
        teamInfo: { 0: { heroId: 120 } },
        weapon: { weaponId: 8 },
        petUId: "pet-101",
      },
    },
  });
  assert.deepEqual(presets[101], {
    teamType: 101,
    battleTeam: { 0: 120 },
    lordWeaponId: 8,
    petUId: "pet-101",
  });
});

test("star challenge covers every enabled team member exactly once", () => {
  assert.deepEqual(
    getNightmareStarAccountIds([
      {
        enabled: true,
        members: [{ tokenId: "a" }, { tokenId: "b" }],
      },
      {
        enabled: true,
        members: [{ tokenId: "b" }, { tokenId: "c" }],
      },
      {
        enabled: false,
        members: [{ tokenId: "disabled" }],
      },
    ]),
    ["a", "b", "c"],
  );
});

test("star challenge sends one request per layer, then claims and draws", async () => {
  const server = createStarServer();
  const result = await runNightmareStarChallenge(server.send, options);

  assert.equal(result.success, true);
  assert.equal(result.challenges.length, 8);
  assert.equal(server.startBossCalls.length, 8);
  assert.deepEqual(
    server.calls.find((entry) => entry.cmd === "presetteam_typegetinfo").params
      .types,
    [101, 102, 103, 104, 105, 106, 107, 108],
  );
  assert.deepEqual(
    server.startBossCalls.map((entry) => entry.presetTeamType),
    [101, 102, 103, 104, 105, 106, 107, 108],
  );
  assert.equal(server.startBossCalls[0].battleTeam.get(0), 120);
  assert.equal(server.startBossCalls[7].battleTeam.get(0), 127);
  assert.equal(result.state.totalStars, 8);
  assert.match(result.summary, /挑战完成 8 层（1星8层）/);
  assert.deepEqual(
    result.claimedMilestones.map((entry) => entry.totalStars),
    [2, 4, 6, 8],
  );
  assert.equal(result.draws.copper.draws, 3);
  assert.equal(result.draws.silver.draws, 1);
  assert.equal(result.draws.gold.draws, 0);
});

test("star challenge skips layers that already consumed a weekly attempt", async () => {
  const server = createStarServer({
    baseCounts: {
      1: 1,
      2: 1,
      3: 1,
      4: 1,
      5: 1,
      6: 1,
      7: 1,
    },
  });
  const result = await runNightmareStarChallenge(server.send, options);
  assert.equal(result.success, true);
  assert.equal(server.startBossCalls.length, 1);
  assert.equal(server.startBossCalls[0].bossId, 8);
});

test("ineligible account with no historical progress performs no writes", async () => {
  const server = createStarServer({ eligible: false, maxLevel: 7 });
  const result = await runNightmareStarChallenge(server.send, options);
  assert.equal(result.success, true);
  assert.equal(result.skipped, true);
  assert.equal(server.startBossCalls.length, 0);
  assert.equal(
    server.calls.some((entry) => entry.cmd === "nmext_claimstarreward"),
    false,
  );
  assert.equal(
    server.calls.some((entry) => entry.cmd === "nmext_drawturntable"),
    false,
  );
});

test("unknown challenge result is retried once only after count remains unchanged", async () => {
  const server = createStarServer({
    baseCounts: {
      2: 1,
      3: 1,
      4: 1,
      5: 1,
      6: 1,
      7: 1,
      8: 1,
    },
    startBossFailure: {
      times: 1,
      error: new Error("request timeout"),
    },
  });
  const result = await runNightmareStarChallenge(server.send, options);
  assert.equal(result.success, true);
  assert.equal(server.startBossCalls.length, 2);
  assert.equal(server.starFightCntMap[1], 1);
  assert.equal(result.challenges.find((entry) => entry.bossId === 1).sends, 2);
});

test("operation-too-fast responses are retried after cooldown without skipping the layer", async () => {
  const rateLimit = new Error("[400312] 操作过快，请稍后再试");
  rateLimit.code = 400312;
  const server = createStarServer({
    baseCounts: {
      1: 1,
      2: 1,
      3: 1,
      5: 1,
      6: 1,
      7: 1,
      8: 1,
    },
    startBossFailure: {
      times: 2,
      error: rateLimit,
    },
  });
  const result = await runNightmareStarChallenge(server.send, options);
  assert.equal(result.success, true);
  assert.equal(server.startBossCalls.length, 3);
  assert.equal(server.startBossCalls[0].bossId, 4);
  assert.equal(server.starFightCntMap[4], 1);
  assert.equal(
    result.challenges.find((entry) => entry.bossId === 4).status,
    "completed",
  );
});

test("a second unknown challenge result is not sent a third time", async () => {
  const server = createStarServer({
    baseCounts: {
      2: 1,
      3: 1,
      4: 1,
      5: 1,
      6: 1,
      7: 1,
      8: 1,
    },
    startBossFailure: {
      times: 2,
      error: new Error("request timeout"),
    },
  });
  const result = await runNightmareStarChallenge(server.send, options);
  assert.equal(result.success, false);
  assert.equal(server.startBossCalls.length, 2);
  assert.equal(
    result.unresolved.some((entry) => entry.bossId === 1),
    true,
  );
  assert.match(result.summary, /挑战完成 0 层，失败 1 层/);
});

test("explicit protocol rejection is not retried", async () => {
  const error = new Error("未通关普通十殿第8层");
  error.code = 7100100;
  const server = createStarServer({
    baseCounts: {
      2: 1,
      3: 1,
      4: 1,
      5: 1,
      6: 1,
      7: 1,
      8: 1,
    },
    startBossFailure: { times: 99, error },
  });
  const result = await runNightmareStarChallenge(server.send, options);
  assert.equal(result.success, false);
  assert.equal(server.startBossCalls.length, 1);
});
