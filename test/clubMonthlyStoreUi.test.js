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

test("batch daily exposes separate club monthly and weekly store purchases", () => {
  assert.match(
    batchConstants,
    /label: "购买俱乐部月度商品", value: "clubMonthlyStorePurchase"/,
  );
  assert.match(
    batchConstants,
    /label: "购买俱乐部周商品", value: "clubWeeklyStorePurchase"/,
  );
  assert.match(batchDaily, /@click="clubMonthlyStorePurchase"/);
  assert.match(batchDaily, /@click="clubWeeklyStorePurchase"/);
  assert.match(
    batchDaily,
    /taskForm\.selectedTasks\.includes\('clubMonthlyStorePurchase'\)/,
  );
  assert.match(
    batchDaily,
    /taskForm\.selectedTasks\.includes\('clubWeeklyStorePurchase'\)/,
  );
  assert.match(batchDaily, /只读取助威商店、金盐宝商店和盐晶商店/);
  assert.match(batchDaily, /只读取盐锭商店/);
  assert.match(batchDaily, /页面顶部“俱乐部商店配置”统一配置全部服务器账号/);
  assert.match(
    batchDaily,
    /name: "clubStore",[\s\S]*?"clubMonthlyStorePurchase"[\s\S]*?"clubWeeklyStorePurchase"/,
  );
  assert.match(batchDaily, /CLUB_MONTHLY_STORE_SCHEDULE/);
  assert.match(batchDaily, /CLUB_WEEKLY_STORE_SCHEDULE/);
  assert.doesNotMatch(batchDaily, /启用该账号/);
  assert.doesNotMatch(batchDaily, /setClubStoreAccountEnabled/);
  assert.match(batchDaily, /俱乐部商店配置/);
  assert.match(batchDaily, /@click="openClubStoreConfigModal"/);
  assert.doesNotMatch(batchDaily, /openClubStoreConfigModal\('manual'\)/);
  assert.doesNotMatch(batchDaily, /openClubStoreConfigModal\('task'\)/);
  assert.match(batchDaily, /俱乐部商店账号配置/);
  assert.match(batchDaily, /saveClubStoreProfiles/);
  assert.match(batchDaily, /copyClubStoreProfileToAllAccounts/);
  assert.match(
    batchDaily,
    /\.club-store-config-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2/,
  );
  assert.match(
    batchDaily,
    /v-model:value="clubStoreConfigActiveStoreId"[\s\S]*?type="segment"/,
  );
  assert.match(batchDaily, /clubStoreGroupSelectedCount\(account\.id/);
  assert.match(batchDaily, /loadServerAccounts\(\{ quiet: true \}\)/);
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
