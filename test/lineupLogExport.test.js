import assert from "node:assert/strict";
import test from "node:test";
import {
  buildLineupLogExport,
  sanitizeLineupLogValue,
  summarizeLineupRun,
} from "../src/utils/lineup/lineupLogExport.js";

test("lineup log export strips credentials and summarizes timing and rate limits", () => {
  const start = Date.parse("2026-12-30T10:00:00.000Z");
  const run = {
    id: "run-1",
    tokenId: "secret-token-id",
    roleId: 101336362,
    targetName: "吴国",
    status: "completed",
    phase: "completed",
    error: null,
    createdAt: new Date(start).toISOString(),
    updatedAt: new Date(start + 1000).toISOString(),
    beforeSnapshot: { roleId: 101336362, heroes: { 119: { pearlId: 11 } } },
    beforeLog: { roleId: 101336362, power: 100 },
    finalLog: { roleId: 101336362, power: 100 },
    finalVerification: { ok: true, mismatches: [] },
    rollback: null,
    nested: {
      token: "secret",
      roleToken: "secret-role-token",
      connId: 123456,
      keep: "safe",
    },
    actions: [
      {
        stage: "swap",
        cmd: "hero_exchange",
        ok: true,
        sentAt: new Date(start + 100).toISOString(),
        attempts: [{ attempt: 1, ok: true }],
      },
      {
        stage: "research",
        cmd: "legion_research",
        ok: true,
        sentAt: new Date(start + 400).toISOString(),
        attempts: [{ attempt: 1, ok: true }],
      },
      {
        stage: "research",
        cmd: "legion_research",
        ok: true,
        sentAt: new Date(start + 650).toISOString(),
        attempts: [
          {
            attempt: 1,
            ok: false,
            rateLimited: true,
            error: "[200400] 操作太快",
          },
          { attempt: 2, ok: true },
        ],
      },
    ],
  };

  const payload = buildLineupLogExport(run, {
    target: { name: "吴国", formation: { heroes: {} }, token: "must-remove" },
    executor: { commandDelayMs: 160, researchDelayMs: 90 },
  });

  assert.equal(payload.format, "xyzw-lineup-log");
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.summary.actionCount, 3);
  assert.equal(payload.summary.rateLimitAttempts, 1);
  assert.equal(payload.summary.commandGaps.avgMs, 275);
  assert.equal(payload.summary.elapsedMs, 1000);
  assert.equal(payload.executorConfig.commandDelayMs, 160);
  assert.equal(payload.targetPreset.name, "吴国");
  assert.equal(payload.targetPreset.token, undefined);
  assert.equal(payload.run.tokenId, undefined);
  assert.equal(payload.run.nested.token, undefined);
  assert.equal(payload.run.nested.roleToken, undefined);
  assert.equal(payload.run.nested.connId, undefined);
  assert.equal(payload.run.nested.keep, "safe");
  assert.deepEqual(payload.run.beforeSnapshot, {
    roleId: 101336362,
    heroes: { 119: { pearlId: 11 } },
  });
  assert.equal(sanitizeLineupLogValue("plain"), "plain");
});

test("lineup log summary keeps failed verification without losing rollback details", () => {
  const summary = summarizeLineupRun({
    id: "failed-1",
    status: "failed_recovered",
    failedVerification: {
      ok: false,
      mismatches: [{ field: "battleTeam.0" }],
    },
    rollback: { ok: true },
    actions: [],
  });
  assert.equal(summary.mismatchCount, 1);
  assert.equal(summary.rollbackOk, true);
});
