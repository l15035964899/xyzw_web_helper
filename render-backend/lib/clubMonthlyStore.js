import {
  CLUB_STORE_ITEMS,
  createClubStorePurchaseTarget,
} from "./clubStoreCatalog.js";

export const CLUB_MONTHLY_STORE_TARGETS = Object.freeze([
  createClubStorePurchaseTarget(8),
  createClubStorePurchaseTarget(9),
  createClubStorePurchaseTarget(205, {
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

function periodText(target) {
  return target.refreshPeriod === "weekly" ? "本周" : "本月";
}

function resultForTarget(
  resultCmd,
  target,
  before,
  after,
  message,
  status = "success",
) {
  return {
    cmd: resultCmd,
    goodsId: target.goodsId,
    itemId: target.itemId,
    name: target.name,
    before,
    after,
    targetQuantity: target.targetQuantity ?? target.monthlyLimit,
    monthlyLimit: target.targetQuantity ?? target.monthlyLimit,
    success: status !== "error",
    status,
    message,
  };
}

function isExpectedBusinessError(error) {
  const errorText = String(error?.message || error);
  return (
    EXPECTED_BUSINESS_PATTERN.test(errorText) ||
    LIMIT_REACHED_PATTERN.test(errorText)
  );
}

async function purchaseTarget(
  send,
  target,
  initialBuyGoods,
  { resultCmd, log },
) {
  const targetQuantity = Number(
    target.targetQuantity ?? target.monthlyLimit ?? 0,
  );
  const before = purchasedCount(initialBuyGoods, target.goodsId);
  const period = periodText(target);
  let buyGoods = initialBuyGoods;
  let after = before;
  let errorMessage = "";

  if (before >= targetQuantity) {
    const result = resultForTarget(
      resultCmd,
      target,
      before,
      before,
      `${target.name}${period}已购买 ${before}/${targetQuantity}`,
      "info",
    );
    log(result.message, "info");
    return { result, buyGoods };
  }

  const remaining = targetQuantity - before;
  const requestCount = target.purchaseRemainingAtOnce ? 1 : remaining;
  for (let index = 0; index < requestCount; index++) {
    const previous = after;
    try {
      const response = await send(
        "legion_storebuygoods",
        {
          id: target.goodsId,
          num: target.purchaseRemainingAtOnce ? targetQuantity - after : 0,
        },
        12000,
      );
      buyGoods = {
        ...buyGoods,
        ...buyGoodsToObject(response?.buyGoods),
      };
      after = purchasedCount(buyGoods, target.goodsId);
      if (after <= previous) {
        buyGoods = await readBuyGoods(send);
        after = purchasedCount(buyGoods, target.goodsId);
      }
      if (after <= previous) {
        errorMessage = "服务器已购数量未增加";
        break;
      }
      if (after >= targetQuantity) break;
    } catch (error) {
      errorMessage = String(error?.message || error);
      try {
        buyGoods = await readBuyGoods(send);
        after = purchasedCount(buyGoods, target.goodsId);
      } catch {
        // Keep the last known server count when verification is unavailable.
      }
      break;
    }
  }

  const complete = after >= targetQuantity;
  const expectedBusiness = isExpectedBusinessError(errorMessage);
  const status = complete
    ? errorMessage
      ? "warning"
      : "success"
    : expectedBusiness
      ? "warning"
      : "error";
  const message = complete
    ? errorMessage
      ? `${target.name}购买结果曾不确定，复查确认${period}已购 ${after}/${targetQuantity}`
      : `${target.name}购买完成，${period}已购 ${after}/${targetQuantity}`
    : `${target.name}购买失败：${errorMessage || "服务器已购数量未增加"}（${period}已购 ${after}/${targetQuantity}）`;
  const result = resultForTarget(
    resultCmd,
    target,
    before,
    after,
    message,
    status,
  );
  log(result.message, status);
  return { result, buyGoods };
}

export async function purchaseClubStoreItems(
  send,
  {
    targets = CLUB_MONTHLY_STORE_TARGETS,
    resultCmd = "clubStorePurchase",
    currencyBudgets = null,
    log = () => {},
  } = {},
) {
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new Error("俱乐部商店购买目标为空");
  }
  let buyGoods = await readBuyGoods(send);
  const results = [];

  for (const target of targets) {
    const targetQuantity = Number(target.targetQuantity ?? target.monthlyLimit);
    if (!Number.isFinite(targetQuantity) || targetQuantity <= 0) {
      continue;
    }
    const before = purchasedCount(buyGoods, target.goodsId);
    const remaining = Math.max(0, targetQuantity - before);
    const budgetValue = Number(
      currencyBudgets?.[target.refreshPeriod]?.[target.costItemId],
    );
    if (remaining > 0 && Number.isFinite(budgetValue)) {
      const currentSpend = CLUB_STORE_ITEMS.filter(
        (entry) =>
          entry.refreshPeriod === target.refreshPeriod &&
          entry.costItemId === target.costItemId,
      ).reduce(
        (total, entry) =>
          total + purchasedCount(buyGoods, entry.goodsId) * entry.unitPrice,
        0,
      );
      const plannedSpend = remaining * Number(target.unitPrice || 0);
      if (currentSpend + plannedSpend > budgetValue) {
        const result = resultForTarget(
          resultCmd,
          target,
          before,
          before,
          `${target.name}超过${periodText(target)}预算 ${budgetValue}，已跳过`,
          "warning",
        );
        results.push(result);
        log(result.message, "warning");
        continue;
      }
    }
    const purchased = await purchaseTarget(send, target, buyGoods, {
      resultCmd,
      log,
    });
    buyGoods = purchased.buyGoods;
    results.push(purchased.result);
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

export function purchaseClubMonthlyStoreItems(send, options = {}) {
  return purchaseClubStoreItems(send, {
    ...options,
    targets: CLUB_MONTHLY_STORE_TARGETS,
    resultCmd: "clubMonthlyStorePurchase",
  });
}
