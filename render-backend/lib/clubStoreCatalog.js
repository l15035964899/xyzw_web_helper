export const CLUB_STORE_CATALOG_SOURCE = Object.freeze({
  gameBundleVersion: "22c3b",
  configVersion: "78fbc",
  capturedAt: "2026-12-03",
  table: "LegionStoreConf",
});

export const CLUB_WEEKLY_STORE_IDS = Object.freeze([1]);
export const CLUB_MONTHLY_STORE_IDS = Object.freeze([2, 3, 4]);

export const CLUB_STORE_DEFINITIONS = Object.freeze({
  1: Object.freeze({
    storeId: 1,
    name: "盐锭商店",
    refreshPeriod: "weekly",
    costItemId: 1019,
    costItemName: "盐锭",
  }),
  2: Object.freeze({
    storeId: 2,
    name: "助威商店",
    refreshPeriod: "monthly",
    costItemId: 2101,
    costItemName: "助威币",
  }),
  3: Object.freeze({
    storeId: 3,
    name: "金盐宝商店",
    refreshPeriod: "monthly",
    costItemId: 1035,
    costItemName: "金盐宝",
  }),
  4: Object.freeze({
    storeId: 4,
    name: "盐晶商店",
    refreshPeriod: "monthly",
    costItemId: 1038,
    costItemName: "盐晶",
  }),
});

function item(goodsId, storeId, itemId, name, quantity, limit, unitPrice) {
  const store = CLUB_STORE_DEFINITIONS[storeId];
  return Object.freeze({
    goodsId,
    storeId,
    storeName: store.name,
    refreshPeriod: store.refreshPeriod,
    itemId,
    name,
    quantity,
    limit,
    spendType: 4,
    costItemId: store.costItemId,
    costItemName: store.costItemName,
    unitPrice,
  });
}

export const CLUB_STORE_ITEMS = Object.freeze([
  item(1, 1, 1020, "皮肤币", 1, 5, 2),
  item(2, 1, 1014, "军团币", 5000, 1, 100),
  item(3, 1, 1003, "进阶石", 8000, 1, 100),
  item(4, 1, 1006, "精铁", 20000, 1, 100),
  item(5, 1, 1022, "白玉", 10000, 1, 100),
  item(6, 1, 10101, "四圣宝珠碎片", 1, 1, 40),

  item(7, 2, 3007, "随机红将碎片", 100, 1, 20),
  item(8, 2, 1022, "白玉", 2000, 1, 20),
  item(9, 2, 1014, "军团币", 1000, 1, 20),
  item(10, 2, 1003, "进阶石", 1600, 20, 20),
  item(11, 2, 1006, "精铁", 4000, 20, 20),
  item(12, 2, 30004, "四圣转星镜", 1, 1, 150),

  item(101, 3, 1033, "灵贝", 10, 1, 100),
  item(102, 3, 1013, "珍珠", 30, 1, 100),
  item(103, 3, 1022, "白玉", 30000, 1, 100),
  item(104, 3, 1014, "军团币", 20000, 1, 100),

  item(201, 4, 10002, "四圣蓝玉", 100, 60, 10),
  item(202, 4, 10003, "四圣红玉", 1, 60, 10),
  item(203, 4, 15001, "成长脆饼", 1000, 60, 10),
  item(204, 4, 15002, "幻彩灵果", 20, 60, 10),
  item(205, 4, 37011, "斑点蛋", 1, 4, 1),
]);

const ITEM_MAP = new Map(
  CLUB_STORE_ITEMS.map((entry) => [entry.goodsId, entry]),
);

export function getClubStoreItem(goodsId) {
  return ITEM_MAP.get(Number(goodsId)) || null;
}

export function listClubStoreItems(storeId) {
  return CLUB_STORE_ITEMS.filter((entry) => entry.storeId === Number(storeId));
}

export function createClubStorePurchaseTarget(
  goodsId,
  { targetQuantity = null, purchaseRemainingAtOnce = false } = {},
) {
  const entry = getClubStoreItem(goodsId);
  if (!entry) throw new Error(`未知俱乐部商店商品: ${goodsId}`);
  const target = Math.max(
    0,
    Math.min(
      entry.limit,
      Math.trunc(Number(targetQuantity ?? entry.limit) || 0),
    ),
  );
  return Object.freeze({
    goodsId: entry.goodsId,
    storeId: entry.storeId,
    storeName: entry.storeName,
    refreshPeriod: entry.refreshPeriod,
    itemId: entry.itemId,
    name: entry.name,
    spendType: entry.spendType,
    costItemId: entry.costItemId,
    costItemName: entry.costItemName,
    unitPrice: entry.unitPrice,
    targetQuantity: target,
    purchaseRemainingAtOnce,
  });
}
