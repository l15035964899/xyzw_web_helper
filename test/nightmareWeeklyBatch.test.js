import assert from "node:assert/strict";
import test from "node:test";
import {
  getNightmareWeekKey,
  getNightmareWeeklyBatchTaskId,
  isNightmareWeeklyBatchComplete,
  normalizeNightmareWeeklyBatchState,
  pendingNightmareWeeklyTeams,
  updateNightmareWeeklyBatchTeam,
} from "../render-backend/lib/nightmareWeeklyBatch.js";

const teams = [
  { id: "team-1", name: "安安" },
  { id: "team-2", name: "秋秋" },
  { id: "team-3", name: "AI" },
];

test("nightmare weekly batch changes week at Shanghai Monday midnight", () => {
  assert.equal(
    getNightmareWeekKey(new Date("2026-12-06T15:59:59.000Z")),
    "2026-11-30",
  );
  assert.equal(
    getNightmareWeekKey(new Date("2026-12-06T16:00:00.000Z")),
    "2026-12-07",
  );
  assert.equal(
    getNightmareWeeklyBatchTaskId("2026-12-07"),
    "nightmare-weekly-batch:2026-12-07",
  );
});

test("nightmare lottery waits until every configured team succeeds", () => {
  let state = normalizeNightmareWeeklyBatchState(null, {
    teams,
    now: new Date("2026-12-08T04:00:00.000Z"),
  });
  state = updateNightmareWeeklyBatchTeam(state, "team-1", "completed", {
    success: true,
  });
  state = updateNightmareWeeklyBatchTeam(state, "team-2", "completed", {
    success: true,
  });
  assert.equal(isNightmareWeeklyBatchComplete(state), false);
  assert.deepEqual(pendingNightmareWeeklyTeams(state), ["AI"]);

  state = updateNightmareWeeklyBatchTeam(state, "team-3", "completed", {
    success: true,
  });
  assert.equal(isNightmareWeeklyBatchComplete(state), true);
  assert.deepEqual(pendingNightmareWeeklyTeams(state), []);
});

test("failed or skipped teams keep the weekly lottery gated", () => {
  let state = normalizeNightmareWeeklyBatchState(null, { teams });
  for (const team of teams) {
    state = updateNightmareWeeklyBatchTeam(state, team.id, "completed", {
      success: true,
    });
  }
  state = updateNightmareWeeklyBatchTeam(state, "team-2", "skipped", {
    success: false,
    error: "美梦枕头不足",
  });
  assert.equal(isNightmareWeeklyBatchComplete(state), false);
  assert.deepEqual(pendingNightmareWeeklyTeams(state), ["秋秋"]);
});

test("a new week resets team completion and lottery state", () => {
  const previous = {
    ...normalizeNightmareWeeklyBatchState(null, {
      teams,
      now: new Date("2026-12-08T04:00:00.000Z"),
    }),
    lotteryCompletedAt: "2026-12-09T04:00:00.000Z",
    starChallengeCompletedAt: "2026-12-09T05:00:00.000Z",
    starChallengeStatus: "completed",
    starChallengeErrors: true,
  };
  const next = normalizeNightmareWeeklyBatchState(previous, {
    teams,
    now: new Date("2026-12-15T04:00:00.000Z"),
  });
  assert.equal(next.weekKey, "2026-12-14");
  assert.equal(next.lotteryCompletedAt, null);
  assert.equal(next.starChallengeCompletedAt, null);
  assert.equal(next.starChallengeStatus, "pending");
  assert.equal(next.starChallengeErrors, false);
  assert.ok(
    Object.values(next.teams).every((team) => team.status === "pending"),
  );
});

test("same-week lottery errors survive reload so the next trigger can retry", () => {
  const previous = {
    ...normalizeNightmareWeeklyBatchState(null, {
      teams,
      now: new Date("2026-12-14T00:00:00.000Z"),
    }),
    lotteryCompletedAt: "2026-12-14T00:10:25.000Z",
    lotteryStatus: "completed-with-errors",
    lotteryErrors: true,
  };
  const restored = normalizeNightmareWeeklyBatchState(previous, {
    teams,
    now: new Date("2026-12-14T09:00:00.000Z"),
  });
  assert.equal(restored.lotteryCompletedAt, previous.lotteryCompletedAt);
  assert.equal(restored.lotteryErrors, true);
});
