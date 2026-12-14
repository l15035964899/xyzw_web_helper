import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runApexGuessForClient } from "../render-backend/lib/apexGuessRunner.js";

const nativeTasks = await readFile(
  new URL("../render-backend/lib/nativeBatchTasks.js", import.meta.url),
  "utf8",
);
const dockerfile = await readFile(
  new URL("../Dockerfile.nas-all", import.meta.url),
  "utf8",
);

function openRound(scheduleId = 100) {
  return [
    {
      season: 1,
      round: 1,
      tabs: [{ scheduleId, stage: 4, title: "64强赛" }],
    },
  ];
}

function immediateAction(_action, task) {
  return task(0);
}

test("Apex guess treats a closed knockout window as a successful skip", async () => {
  const calls = [];
  const result = await runApexGuessForClient(
    async (cmd) => {
      calls.push(cmd);
      return { apexRoleInfo: { guessMap: {}, resetTime: { day: "261214" } } };
    },
    { resolveRounds: () => [] },
  );
  assert.deepEqual(calls, ["apex_getroleinfo"]);
  assert.equal(result.success, true);
  assert.equal(result.status, "info");
  assert.equal(result.skipped, true);
});

test("Apex guess chooses the team with the highest support count", async () => {
  const guesses = [];
  const result = await runApexGuessForClient(
    async (cmd, params) => {
      if (cmd === "apex_getroleinfo") {
        return { apexRoleInfo: { guessMap: {}, resetTime: { day: "261214" } } };
      }
      if (cmd === "apex_getguesslist") {
        assert.equal(params.idx, 0);
        return {
          apexGuessList: [
            [
              { teamId: "team-a", name: "甲队", cheerCnt: 10 },
              { teamId: "team-b", name: "乙队", cheerCnt: 30 },
            ],
          ],
          last: true,
        };
      }
      assert.equal(cmd, "apex_guess");
      guesses.push(params.teamId);
      return {};
    },
    {
      resolveRounds: openRound,
      advanceNumFor: () => 1,
      actionRunner: immediateAction,
    },
  );
  assert.deepEqual(guesses, ["team-b"]);
  assert.equal(result.success, true);
  assert.match(result.message, /成功 1/);
});

test("Apex guess reports a deferred warning when the server rate limits", async () => {
  const result = await runApexGuessForClient(
    async (cmd) => {
      if (cmd === "apex_getroleinfo") {
        return { apexRoleInfo: { guessMap: {}, resetTime: { day: "261214" } } };
      }
      if (cmd === "apex_getguesslist") {
        return {
          apexGuessList: [
            [
              { teamId: "team-a", name: "甲队", cheerCnt: 10 },
              { teamId: "team-b", name: "乙队", cheerCnt: 30 },
            ],
          ],
          last: true,
        };
      }
      throw new Error("[200400] 操作太快");
    },
    {
      resolveRounds: openRound,
      advanceNumFor: () => 1,
      actionRunner: (_action, task) => task(0),
    },
  );
  assert.equal(result.success, false);
  assert.equal(result.status, "warning");
  assert.equal(result.deferred, true);
  assert.match(result.message, /限流/);
});

test("server and image register the scheduled Apex guess task", () => {
  assert.match(nativeTasks, /batchApexGuess:/);
  assert.match(nativeTasks, /case "batchApexGuess"/);
  assert.match(dockerfile, /COPY src\/utils\/apexRules\.js/);
  assert.match(dockerfile, /COPY src\/utils\/apexRateLimit\.js/);
  assert.match(dockerfile, /COPY src\/utils\/apexStageMap\.js/);
});
