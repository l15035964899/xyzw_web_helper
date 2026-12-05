import assert from "node:assert/strict";
import test from "node:test";
import {
  getWeirdTowerTaskGate,
  splitWeeklyTaskKeys,
  verifyWeeklyActivityWithGame,
  WeeklyActivityStateStore,
} from "../render-backend/lib/weeklyActivityState.js";
import { calculateWeeklyActivityState } from "../src/utils/weeklyActivity.js";

function at(value) {
  return new Date(`${value}+08:00`);
}

function activityResponse(ids) {
  return {
    activity: {
      activity: ids.map((id) => ({ id, type: 4 })),
      myStoreInfo: {},
    },
  };
}

test("tower task gates distinguish climbing, aftercare and closed windows", () => {
  const climb = calculateWeeklyActivityState(at("2026-12-04T12:10:00"));
  assert.equal(getWeirdTowerTaskGate("climbWeirdTower", climb).allowed, true);
  assert.equal(
    getWeirdTowerTaskGate("batchUseAndMergeItems", climb).allowed,
    true,
  );

  const aftercare = calculateWeeklyActivityState(at("2026-12-11T00:10:00"));
  const climbGate = getWeirdTowerTaskGate("climbWeirdTower", aftercare);
  assert.equal(climbGate.allowed, false);
  assert.match(climbGate.reason, /收尾期/);
  assert.equal(
    getWeirdTowerTaskGate("batchUseAndMergeItems", aftercare).allowed,
    true,
  );

  const closed = calculateWeeklyActivityState(at("2026-12-11T12:10:00"));
  assert.equal(
    getWeirdTowerTaskGate("batchClaimFreeEnergy", closed).allowed,
    false,
  );
});

test("mixed tasks only remove their closed weird-tower subtasks", () => {
  const state = calculateWeeklyActivityState(at("2026-12-18T12:10:00"));
  const result = splitWeeklyTaskKeys(
    ["startBatch", "climbWeirdTower", "batchUseAndMergeItems"],
    state,
  );
  assert.deepEqual(result.allowed, ["startBatch"]);
  assert.deepEqual(
    result.skipped.map(({ key }) => key),
    ["climbWeirdTower", "batchUseAndMergeItems"],
  );
});

test("game activity verification detects a rotation mismatch", () => {
  const blackMarket = calculateWeeklyActivityState(at("2026-12-04T12:10:00"));
  const matched = verifyWeeklyActivityWithGame(
    blackMarket,
    activityResponse([9, 5]),
  );
  assert.equal(matched.gameVerification.status, "matched");
  assert.deepEqual(matched.gameVerification.activityIds, [5, 9]);

  const mismatched = verifyWeeklyActivityWithGame(
    blackMarket,
    activityResponse([6]),
  );
  assert.equal(mismatched.gameVerification.status, "mismatch");
  assert.equal(mismatched.gameVerification.matched, false);
  assert.match(mismatched.gameVerification.message, /不一致/);
});

test("activity verification is not required during Friday aftercare", () => {
  const aftercare = calculateWeeklyActivityState(at("2026-12-11T01:00:00"));
  const verified = verifyWeeklyActivityWithGame(
    aftercare,
    activityResponse([]),
  );
  assert.equal(verified.gameVerification.status, "not_applicable");
  assert.equal(verified.canMaintainWeirdTower, true);
});

test("persisted game verification survives a restart for the same period only", async () => {
  let config = null;
  let state = null;
  const dataStore = {
    getWeeklyActivityConfig: async () => config,
    saveWeeklyActivityConfig: async (value) => {
      config = value;
      return value;
    },
    getWeeklyActivityState: async () => state,
    saveWeeklyActivityState: async (value) => {
      state = value;
      return value;
    },
  };
  let nowValue = at("2026-12-04T12:10:00");
  const store = new WeeklyActivityStateStore({
    dataStore,
    now: () => nowValue,
  });
  await store.initialize();
  await store.verify(activityResponse([9]), {
    tokenId: "account-a",
    tokenName: "测试账号",
  });

  nowValue = at("2026-12-04T16:10:00");
  const restarted = new WeeklyActivityStateStore({
    dataStore,
    now: () => nowValue,
  });
  const restored = await restarted.snapshot({ persist: false });
  assert.equal(restored.gameVerification.status, "matched");
  assert.equal(restored.gameVerification.tokenId, "account-a");

  nowValue = at("2026-12-11T12:10:00");
  const nextPeriod = await restarted.snapshot({ persist: false });
  assert.equal(nextPeriod.weekKey, "recruit");
  assert.equal(nextPeriod.gameVerification.status, "pending");
});

test("Friday aftercare verification does not leak into the noon activity phase", async () => {
  let config = null;
  let state = null;
  const dataStore = {
    getWeeklyActivityConfig: async () => config,
    saveWeeklyActivityConfig: async (value) => {
      config = value;
      return value;
    },
    getWeeklyActivityState: async () => state,
    saveWeeklyActivityState: async (value) => {
      state = value;
      return value;
    },
  };
  let nowValue = at("2026-12-11T11:30:00");
  const store = new WeeklyActivityStateStore({
    dataStore,
    now: () => nowValue,
  });
  await store.initialize();
  await store.verify(activityResponse([]));
  assert.equal(state.gameVerification.status, "not_applicable");

  nowValue = at("2026-12-11T12:10:00");
  const activeState = await store.snapshot({ persist: false });
  assert.equal(activeState.weekKey, "recruit");
  assert.equal(activeState.gameVerification.status, "pending");
});
