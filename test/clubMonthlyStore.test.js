import assert from "node:assert/strict";
import test from "node:test";
import {
  CLUB_MONTHLY_STORE_TARGETS,
  purchaseClubMonthlyStoreItems,
  purchaseClubStoreItems,
} from "../render-backend/lib/clubMonthlyStore.js";
import {
  CLUB_STORE_DEFINITIONS,
  CLUB_STORE_ITEMS,
  createClubStorePurchaseTarget,
  getClubStoreItem,
  listClubStoreItems,
} from "../render-backend/lib/clubStoreCatalog.js";

function createStoreClient(initial = {}) {
  const buyGoods = { ...initial };
  const calls = [];
  return {
    calls,
    buyGoods,
    async sendWithPromise(cmd, params = {}) {
      calls.push({ cmd, params });
      if (cmd === "legion_storegoodslist") return { buyGoods: { ...buyGoods } };
      if (cmd === "legion_storebuygoods") {
        const quantity = Number(params.num) || 1;
        buyGoods[params.id] = Number(buyGoods[params.id] || 0) + quantity;
        return {
          buyGoods: { ...buyGoods },
          reward: Array.from({ length: quantity }, () => ({})),
        };
      }
      throw new Error(`unexpected command: ${cmd}`);
    },
  };
}

test("club monthly store purchase fills only the remaining server limits", async () => {
  const client = createStoreClient({ 8: 1, 9: 0, 205: 1 });
  const result = await purchaseClubMonthlyStoreItems((...args) =>
    client.sendWithPromise(...args),
  );

  assert.deepEqual(
    client.calls
      .filter(({ cmd }) => cmd === "legion_storebuygoods")
      .map(({ params }) => params),
    [
      { id: 9, num: 0 },
      { id: 205, num: 3 },
    ],
  );
  assert.equal(result.purchased, 4);
  assert.equal(result.failed, 0);
  assert.deepEqual(result.buyGoods, { 8: 1, 9: 1, 205: 4 });
});

test("club monthly store purchase skips fully purchased goods", async () => {
  const client = createStoreClient({ 8: 1, 9: 1, 205: 4 });
  const result = await purchaseClubMonthlyStoreItems((...args) =>
    client.sendWithPromise(...args),
  );

  assert.deepEqual(
    client.calls.map(({ cmd }) => cmd),
    ["legion_storegoodslist"],
  );
  assert.equal(result.results.length, 3);
  assert.ok(result.results.every((entry) => entry.status === "info"));
});

test("club monthly store purchase verifies an unknown result without resending", async () => {
  let queryCount = 0;
  const calls = [];
  const send = async (cmd, params = {}) => {
    calls.push({ cmd, params });
    if (cmd === "legion_storegoodslist") {
      queryCount += 1;
      return {
        buyGoods: queryCount === 1 ? { 8: 0 } : { 8: 1, 9: 1, 205: 4 },
      };
    }
    if (cmd === "legion_storebuygoods" && params.id === 8) {
      throw new Error("请求超时");
    }
    if (cmd === "legion_storebuygoods") {
      return { buyGoods: { 8: 1, 9: 1, 205: 4 } };
    }
    throw new Error(cmd);
  };

  const result = await purchaseClubMonthlyStoreItems(send);
  assert.equal(
    calls.filter(
      ({ cmd, params }) => cmd === "legion_storebuygoods" && params.id === 8,
    ).length,
    1,
  );
  assert.equal(result.failed, 0);
  assert.match(result.results[0].message, /复查确认/);
});

test("club monthly store targets match the captured live catalogue", () => {
  assert.deepEqual(
    CLUB_MONTHLY_STORE_TARGETS.map(
      ({ goodsId, storeId, itemId, targetQuantity }) => ({
        goodsId,
        storeId,
        itemId,
        targetQuantity,
      }),
    ),
    [
      { goodsId: 8, storeId: 2, itemId: 1022, targetQuantity: 1 },
      { goodsId: 9, storeId: 2, itemId: 1014, targetQuantity: 1 },
      { goodsId: 205, storeId: 4, itemId: 37011, targetQuantity: 4 },
    ],
  );
});

test("club store catalogue contains every captured item without duplicate ids", () => {
  assert.deepEqual(
    Object.values(CLUB_STORE_DEFINITIONS).map(
      ({ storeId, name, refreshPeriod }) => ({
        storeId,
        name,
        refreshPeriod,
      }),
    ),
    [
      { storeId: 1, name: "盐锭商店", refreshPeriod: "weekly" },
      { storeId: 2, name: "助威商店", refreshPeriod: "monthly" },
      { storeId: 3, name: "金盐宝商店", refreshPeriod: "monthly" },
      { storeId: 4, name: "盐晶商店", refreshPeriod: "monthly" },
    ],
  );
  assert.equal(CLUB_STORE_ITEMS.length, 21);
  assert.equal(
    new Set(CLUB_STORE_ITEMS.map(({ goodsId }) => goodsId)).size,
    21,
  );
  assert.deepEqual(
    [1, 2, 3, 4].map((storeId) => listClubStoreItems(storeId).length),
    [6, 6, 4, 5],
  );
  assert.equal(getClubStoreItem(205).name, "斑点蛋");
  assert.equal(getClubStoreItem(999), null);
});

test("generic club store purchase supports every catalogued item", async () => {
  const client = createStoreClient({ 10: 18 });
  const result = await purchaseClubStoreItems(
    (...args) => client.sendWithPromise(...args),
    {
      targets: [
        createClubStorePurchaseTarget(10, {
          targetQuantity: 20,
        }),
      ],
    },
  );

  assert.deepEqual(
    client.calls
      .filter(({ cmd }) => cmd === "legion_storebuygoods")
      .map(({ params }) => params),
    [
      { id: 10, num: 0 },
      { id: 10, num: 0 },
    ],
  );
  assert.equal(result.purchased, 2);
  assert.equal(result.results[0].after, 20);
  assert.equal(result.results[0].cmd, "clubStorePurchase");
});

test("club store purchase skips a target that would exceed the currency budget", async () => {
  const client = createStoreClient({ 10: 18 });
  const result = await purchaseClubStoreItems(
    (...args) => client.sendWithPromise(...args),
    {
      targets: [
        createClubStorePurchaseTarget(10, {
          targetQuantity: 20,
        }),
      ],
      currencyBudgets: {
        monthly: { 2101: 380 },
      },
    },
  );

  assert.equal(
    client.calls.filter(({ cmd }) => cmd === "legion_storebuygoods").length,
    0,
  );
  assert.equal(result.results[0].status, "warning");
  assert.match(result.results[0].message, /超过本月预算/);
});
