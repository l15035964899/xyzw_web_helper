import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  claimWarGuessRewards,
  getClaimableWarGuessRewards,
} from "../src/utils/warGuessRewards.js";

function response(items) {
  return { guessLegionList: items };
}

test("only reward entries in claimable state are selected", () => {
  const claimable = getClaimableWarGuessRewards(
    response([
      { id: 10, guessId: 100, state: 2 },
      { id: 10, guessId: 100, state: 2 },
      { id: 11, guessId: 101, state: 3 },
      { id: 12, guessId: 0, state: 2 },
      new Map([
        ["id", 13],
        ["guessId", 103],
        ["state", 2],
      ]),
    ]),
  );
  assert.deepEqual(
    claimable.map(({ id, guessId }) => ({ id, guessId })),
    [
      { id: 10, guessId: 100 },
      { id: 13, guessId: 103 },
    ],
  );
});

test("war cheering rewards are claimed with exact monthly identifiers and verified again", async () => {
  const calls = [];
  const result = await claimWarGuessRewards(async (cmd, params) => {
    calls.push({ cmd, params });
    if (cmd === "warguess_getguessinfo" && calls.length === 1) {
      return response([
        {
          id: 326051,
          guessId: 1795929946,
          state: 2,
          canClaimedReward: [{ type: 3, itemId: 2101, value: 100 }],
        },
      ]);
    }
    if (cmd === "warguess_guessclaim") {
      return { reward: [{ type: 3, itemId: 2101, value: 100 }] };
    }
    return response([{ id: 326051, guessId: 1795929946, state: 3 }]);
  });

  assert.deepEqual(calls, [
    { cmd: "warguess_getguessinfo", params: {} },
    {
      cmd: "warguess_guessclaim",
      params: { guessId: 1795929946, legionId: 326051 },
    },
    { cmd: "warguess_getguessinfo", params: {} },
  ]);
  assert.equal(result.success, true);
  assert.equal(result.claimedCount, 1);
  assert.match(result.message, /助威币 ×100/);
});

test("an empty claim list performs no write command", async () => {
  const calls = [];
  const result = await claimWarGuessRewards(async (cmd, params) => {
    calls.push({ cmd, params });
    return response([{ id: 326051, guessId: 1795929946, state: 3 }]);
  });
  assert.deepEqual(calls, [{ cmd: "warguess_getguessinfo", params: {} }]);
  assert.equal(result.success, true);
  assert.equal(result.status, "info");
});

test("browser, backend and server image register the captured monthly reward protocol", async () => {
  const [backend, browser, dockerfile] = await Promise.all([
    readFile(
      new URL("../render-backend/lib/gameClient.js", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../src/utils/xyzwWebSocket.js", import.meta.url), "utf8"),
    readFile(new URL("../Dockerfile.nas-all", import.meta.url), "utf8"),
  ]);
  for (const source of [backend, browser]) {
    assert.match(source, /warguess_getguessinfo/);
    assert.match(source, /warguess_guessclaim/);
    assert.match(source, /warguess_getguessinforesp/);
    assert.match(source, /warguess_guessclaimresp/);
  }
  assert.match(
    dockerfile,
    /COPY src\/utils\/warGuessRewards\.js \/src\/utils\/warGuessRewards\.js/,
  );
});
