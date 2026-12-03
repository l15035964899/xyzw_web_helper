export const CLUB_MONTHLY_STORE_TARGETS = Object.freeze([
  Object.freeze({
    goodsId: 8,
    storeId: 2,
    itemId: 1022,
    name: "白玉",
    monthlyLimit: 1,
  }),
  Object.freeze({
    goodsId: 9,
    storeId: 2,
    itemId: 1014,
    name: "军团币",
    monthlyLimit: 1,
  }),
  Object.freeze({
    goodsId: 205,
    storeId: 4,
    itemId: 37011,
    name: "斑点蛋",
    monthlyLimit: 4,
    purchaseRemainingAtOnce: true,
  }),
]);

const LIMIT_REACHED_PATTERN = /2300370|俱乐部商品购买数量超出上限|已售罄|限购/;
const EXPECTED_BUSINESS_PATTERN =
  /2300370|物品不存在|不足|未加入俱乐部|限购|已售罄/;

function buyGoodsToObject(buyGoods) {
  if (buyGoods instanceof Map) return Object.fromEntries(buyGoods);
  return buyGoods && typeof buyGoods === "object" ? buyGoods : {};
}

function purchasedCount(buyGoods, goodsId) {
  const value = Number(buyGoodsToObject(buyGoods)[goodsId]);
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

async function readBuyGoods(send) {
  const response = await send("legion_storegoodslist", {}, 10000);
  if (!response?.buyGoods) {
    throw new Error("俱乐部商店响应缺少 buyGoods");
  }
  return buyGoodsToObject(response.buyGoods);
}

function resultForTarget(target, before, after, message, status = "success") {
  return {
    cmd: "clubMonthlyStorePurchase",
    goodsId: target.goodsId,
    itemId: target.itemId,
    name: target.name,
    before,
    after,
    monthlyLimit: target.monthlyLimit,
    success: status !== "error",
    status,
    message,
  };
}

export async function purchaseClubMonthlyStoreItems(
  send,
  { log = () => {} } = {},
) {
  let buyGoods = await readBuyGoods(send);
  const results = [];

  for (const target of CLUB_MONTHLY_STORE_TARGETS) {
    const before = purchasedCount(buyGoods, target.goodsId);
    const remaining = Math.max(0, target.monthlyLimit - before);
    if (remaining === 0) {
      const result = resultForTarget(
        target,
        before,
        before,
        `${target.name}本月已购买 ${before}/${target.monthlyLimit}`,
        "info",
      );
      results.push(result);
      log(result.message, "info");
      continue;
    }

    const quantity = target.purchaseRemainingAtOnce ? remaining : 0;
    try {
      const response = await send(
        "legion_storebuygoods",
        { id: target.goodsId, num: quantity },
        12000,
      );
      buyGoods = {
        ...buyGoods,
        ...buyGoodsToObject(response?.buyGoods),
      };
      let after = purchasedCount(buyGoods, target.goodsId);
      if (after < target.monthlyLimit) {
        buyGoods = await readBuyGoods(send);
        after = purchasedCount(buyGoods, target.goodsId);
      }
      const complete = after >= target.monthlyLimit;
      const result = resultForTarget(
        target,
        before,
        after,
        complete
          ? `${target.name}购买完成，本月已购 ${after}/${target.monthlyLimit}`
          : `${target.name}购买后仍为 ${after}/${target.monthlyLimit}，未重复发送`,
        complete ? "success" : "warning",
      );
      results.push(result);
      log(result.message, complete ? "info" : "warning");
    } catch (error) {
      let after = purchasedCount(buyGoods, target.goodsId);
      try {
        buyGoods = await readBuyGoods(send);
        after = purchasedCount(buyGoods, target.goodsId);
      } catch {
        // Keep the last known server count when verification is unavailable.
      }

      const errorText = String(error?.message || error);
      const completedAfterRetry = after >= target.monthlyLimit;
      const expectedBusiness = EXPECTED_BUSINESS_PATTERN.test(errorText);
      const limitReached = LIMIT_REACHED_PATTERN.test(errorText);
      const status = completedAfterRetry
        ? "warning"
        : expectedBusiness || limitReached
          ? "warning"
          : "error";
      const message = completedAfterRetry
        ? `${target.name}购买结果曾不确定，复查确认已购 ${after}/${target.monthlyLimit}`
        : `${target.name}购买失败：${errorText}（本月已购 ${after}/${target.monthlyLimit}）`;
      const result = resultForTarget(target, before, after, message, status);
      results.push(result);
      log(result.message, status);
    }
  }

  return {
    results,
    buyGoods,
    purchased: results.reduce(
      (total, result) => total + Math.max(0, result.after - result.before),
      0,
    ),
    failed: results.filter((result) => !result.success).length,
  };
}
