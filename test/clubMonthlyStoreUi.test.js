import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const batchDaily = await readFile(
  new URL("../src/views/BatchDailyTasks.vue", import.meta.url),
  "utf8",
);
const batchConstants = await readFile(
  new URL("../src/utils/batch/constants.js", import.meta.url),
  "utf8",
);
const gameClient = await readFile(
  new URL("../render-backend/lib/gameClient.js", import.meta.url),
  "utf8",
);

test("batch daily exposes club monthly store purchase manually and by schedule", () => {
  assert.match(
    batchConstants,
    /label: "俱乐部月度商店购买", value: "clubMonthlyStorePurchase"/,
  );
  assert.match(batchDaily, /@click="clubMonthlyStorePurchase"/);
  assert.match(
    batchDaily,
    /taskForm\.selectedTasks\.includes\('clubMonthlyStorePurchase'\)/,
  );
  assert.match(batchDaily, /助威商店白玉\s*1 个/);
  assert.match(batchDaily, /军团币\s*1 个/);
  assert.match(batchDaily, /盐晶商店斑点蛋\s*4\s*个/);
  assert.match(
    batchDaily,
    /name: "monthly",[\s\S]*?tasks: \[[\s\S]*?"clubMonthlyStorePurchase"/,
  );
});

test("game client registers captured monthly store commands", () => {
  assert.match(gameClient, /legion_storegoodslist: \{\}/);
  assert.match(gameClient, /legion_storebuygoods: \{ id: 0, num: 0 \}/);
  assert.match(
    gameClient,
    /legion_storegoodslistresp: "legion_storegoodslist"/,
  );
  assert.match(gameClient, /legion_storebuygoodsresp: "legion_storebuygoods"/);
});
