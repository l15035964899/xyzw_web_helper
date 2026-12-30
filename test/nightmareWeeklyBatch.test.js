import assert from "node:assert/strict";
import test from "node:test";
import {
  completedNightmareLotteryTokenIds,
  getNightmareWeekKey,
  getNightmareWeeklyBatchTaskId,
  isNightmareWeeklyBatchComplete,
  normalizeNightmareWeeklyBatchState,
  pendingNightmareWeeklyTeams,
  updateNightmareWeeklyBatchLotteryAccounts,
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

test("per-team lottery completion and cooldown survive reload without repeating successful accounts", () => {
  const now = new Date("2026-12-27T16:01:00.000Z");
  let state = normalizeNightmareWeeklyBatchState(null, { teams, now });
  state = updateNightmareWeeklyBatchLotteryAccounts(
    state,
    [
      {
        tokenId: "a",
        success: true,
        attempts: 1,
        draws: 10,
        rateLimited: false,
      },
      {
        tokenId: "b",
        success: false,
        attempts: 1,
        draws: 0,
        warning: "服务器限流",
        rateLimited: true,
        rateLimitedAt: now.getTime(),
        retryAfterMs: 300_000,
      },
    ],
    { now },
  );

  assert.deepEqual(completedNightmareLotteryTokenIds(state), ["a"]);
  assert.equal(state.lotteryAccounts.a.success, true);
  assert.equal(state.lotteryAccounts.b.status, "rate-limited");
  assert.equal(state.lotteryCooldownUntil, "2026-12-27T16:06:00.000Z");

  const restored = normalizeNightmareWeeklyBatchState(state, { teams, now });
  assert.deepEqual(completedNightmareLotteryTokenIds(restored), ["a"]);
  assert.equal(restored.lotteryCooldownUntil, "2026-12-27T16:06:00.000Z");

  const cleared = updateNightmareWeeklyBatchLotteryAccounts(
    restored,
    [
      {
        tokenId: "b",
        success: true,
        attempts: 2,
        draws: 8,
        rateLimited: false,
      },
    ],
    { now: new Date("2026-12-27T16:07:00.000Z"), clearCooldown: true },
  );
  assert.deepEqual(completedNightmareLotteryTokenIds(cleared), ["a", "b"]);
  assert.equal(cleared.lotteryCooldownUntil, null);
});
