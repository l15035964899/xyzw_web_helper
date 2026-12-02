import assert from "node:assert/strict";
import test from "node:test";
import { PushRunner } from "../render-backend/lib/pushRunner.js";
import {
  createPushAccountState,
  normalizePushOptions,
} from "../render-backend/lib/pushState.js";

function createClient({
  initialLevel = 100,
  fight = null,
  roleAfterUnknown = null,
} = {}) {
  let roleReads = 0;
  const calls = [];
  const client = {
    connected: true,
    battleVersion: 240999,
    async connect() {
      calls.push("connect");
    },
    disconnect() {
      this.connected = false;
      calls.push("disconnect");
    },
    send(cmd, params) {
      calls.push({ cmd, params });
    },
    async ensureBattleVersion() {
      calls.push("ensureBattleVersion");
      return 240999;
    },
    async sendWithPromise(cmd, params) {
      calls.push({ cmd, params });
      if (cmd === "role_getroleinfo") {
        roleReads += 1;
        const level =
          roleReads > 2 && roleAfterUnknown != null
            ? roleAfterUnknown
            : initialLevel;
        return {
          role: {
            roleId: 101,
            levelId: level,
            items: [],
            statistics: new Map([["last:login:time", 1700000000]]),
          },
        };
      }
      if (cmd === "fight_calcleveltime") {
        return { battleTime: 1 };
      }
      if (cmd === "fight_level") {
        const fightCallCount = calls.filter(
          (entry) => entry?.cmd === "fight_level",
        ).length;
        if (fightCallCount === 1) {
          return { success: true };
        }
        if (fight) return fight({ calls, params });
        return { success: true, currLevel: initialLevel + 1 };
      }
      return {};
    },
  };
  return { client, calls };
}

function createRunner(client, overrides = {}, stateInput = {}) {
  let currentTime = 0;
  const state = createPushAccountState({
    tokenId: "a",
    tokenName: "账号-A",
    level: 100,
    ...stateInput,
  });
  const runner = new PushRunner({
    token: { id: "a", name: "账号-A" },
    options: normalizePushOptions({
      autoUpgradeHangup: false,
      battleIntervalSeconds: 1,
    }),
    state,
    createClient: () => client,
    now: () => currentTime,
    sleep: async (ms) => {
      currentTime += ms;
    },
    maxBattles: 1,
    ...overrides,
  });
  return { runner, state };
}

test("push runner advances one level after a confirmed victory", async () => {
  const { client, calls } = createClient();
  const { runner, state } = createRunner(client);
  const result = await runner.run();

  assert.equal(result.reason, "batch-complete");
  assert.equal(state.level, 101);
  assert.equal(state.wins, 1);
  assert.equal(state.losses, 0);
  assert.equal(state.battleDurationSeconds, 1);
  assert.equal(state.battleTime, 0);
  assert.equal(calls.filter((entry) => entry?.cmd === "fight_level").length, 2);
});

test("push runner syncs the browser random seed before battle", async () => {
  const { client, calls } = createClient();
  const { runner } = createRunner(client);
  await runner.run();

  const seedCall = calls.find((entry) => entry?.cmd === "system_custom");
  assert.deepEqual(seedCall.params, {
    key: "randomSeed",
    value: 2922172026,
  });
});

test("fight_level timeout reconciles the live level without replaying settlement", async () => {
  const { client, calls } = createClient({
    roleAfterUnknown: 101,
    fight: async () => {
      throw new Error("请求超时: fight_level (15000ms)");
    },
  });
  const { runner, state } = createRunner(client);
  const result = await runner.run();

  assert.equal(result.reason, "batch-complete");
  assert.equal(state.level, 101);
  assert.equal(state.wins, 1);
  assert.equal(calls.filter((entry) => entry?.cmd === "fight_level").length, 2);
});

test("battle version expiry refreshes the version and never blindly replays fight_level", async () => {
  const { client, calls } = createClient({
    roleAfterUnknown: 101,
    fight: async () => {
      const error = new Error("战斗版本已失效");
      error.code = 200750;
      throw error;
    },
  });
  const { runner, state } = createRunner(client);
  const result = await runner.run();

  assert.equal(result.reason, "batch-complete");
  assert.equal(state.level, 101);
  assert.equal(
    calls.filter((entry) => entry === "ensureBattleVersion").length,
    2,
  );
  assert.equal(calls.filter((entry) => entry?.cmd === "fight_level").length, 2);
});

test("fight_level 200020 reconciles an advanced level without recording a loss", async () => {
  const { client, calls } = createClient({
    roleAfterUnknown: 101,
    fight: async () => {
      const error = new Error("[200020] 出了点小问题");
      error.code = 200020;
      throw error;
    },
  });
  const { runner, state } = createRunner(client);
  const result = await runner.run();

  assert.equal(result.reason, "batch-complete");
  assert.equal(state.level, 101);
  assert.equal(state.wins, 1);
  assert.equal(state.losses, 0);
  assert.equal(state.retries, 0);
  assert.equal(calls.filter((entry) => entry?.cmd === "fight_level").length, 2);
});

test("an unclassified fight_level response reconciles the live level instead of recording a loss", async () => {
  const { client, calls } = createClient({
    roleAfterUnknown: 101,
    fight: async () => ({}),
  });
  const { runner, state } = createRunner(client);
  const result = await runner.run();

  assert.equal(result.reason, "batch-complete");
  assert.equal(state.level, 101);
  assert.equal(state.wins, 1);
  assert.equal(state.losses, 0);
  assert.equal(state.retries, 0);
  assert.equal(calls.filter((entry) => entry?.cmd === "fight_level").length, 2);
});

test("a same-level currLevel response records a real loss without reconciliation", async () => {
  const { client, calls } = createClient({
    fight: async () => ({ nextTime: 1700000100, currLevel: 100 }),
  });
  const { runner, state } = createRunner(client);
  const result = await runner.run();

  assert.equal(result.reason, "batch-complete");
  assert.equal(state.status, "idle");
  assert.equal(state.level, 100);
  assert.equal(state.wins, 0);
  assert.equal(state.losses, 1);
  assert.equal(state.retries, 1);
  assert.equal(state.consecutiveErrors, 0);
  assert.match(state.lastError, /未通过当前关卡/);
  assert.equal(
    calls.filter((entry) => entry?.cmd === "role_getroleinfo").length,
    2,
  );
  assert.equal(calls.filter((entry) => entry?.cmd === "fight_level").length, 2);
});

test("ten consecutive failures on the same level stop the runner", async () => {
  const { client } = createClient({
    fight: async () => ({ nextTime: 1700000100, currLevel: 100 }),
  });
  const { runner, state } = createRunner(client, { maxBattles: 11 });

  await assert.rejects(runner.run(), /连续失败 10 次，已停止推图/);
  assert.equal(state.status, "stopped");
  assert.equal(state.level, 100);
  assert.equal(state.losses, 10);
  assert.equal(state.levelFailures, 10);
  assert.equal(state.failureLevel, 100);
  assert.equal(state.levelFailureStop, true);
});

test("a confirmed victory resets the same-level failure count", async () => {
  const { client } = createClient();
  const { runner, state } = createRunner(
    client,
    {},
    {
      levelFailures: 9,
      failureLevel: 100,
    },
  );

  await runner.run();
  assert.equal(state.level, 101);
  assert.equal(state.levelFailures, 0);
  assert.equal(state.failureLevel, 0);
  assert.equal(state.levelFailureStop, false);
});

test("fight_level 200020 with an unchanged level waits for automatic recovery without replaying", async () => {
  const { client, calls } = createClient({
    roleAfterUnknown: 100,
    fight: async () => {
      const error = new Error("[200020] 出了点小问题");
      error.code = 200020;
      throw error;
    },
  });
  const { runner, state } = createRunner(client);

  await assert.rejects(runner.run(), /结算结果未知/);
  assert.equal(state.status, "waiting");
  assert.equal(state.losses, 0);
  assert.equal(state.retries, 0);
  assert.equal(state.consecutiveErrors, 1);
  assert.equal(calls.filter((entry) => entry?.cmd === "fight_level").length, 2);
});

test("force stop interrupts the battle wait before settlement", async () => {
  const { client, calls } = createClient();
  const controller = new AbortController();
  let waitCalls = 0;
  const { runner } = createRunner(client, {
    signal: controller.signal,
    sleep: async () => {
      waitCalls += 1;
      if (waitCalls === 1) controller.abort();
    },
  });

  await assert.rejects(runner.run(), /强制停止/);
  assert.equal(calls.filter((entry) => entry?.cmd === "fight_level").length, 1);
});
