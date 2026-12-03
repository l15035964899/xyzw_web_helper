import {
  createClubStorePurchaseTarget,
  getClubStoreItem,
} from "./clubStoreCatalog.js";

export const CLUB_STORE_PROFILE_VERSION = 1;

function normalizeCurrencyBudgets(value) {
  const source = value && typeof value === "object" ? value : {};
  const result = {};
  for (const period of ["weekly", "monthly"]) {
    const entries = source[period];
    if (!entries || typeof entries !== "object") continue;
    const normalized = {};
    for (const [costItemId, amount] of Object.entries(entries)) {
      const id = Number(costItemId);
      const parsed = Number(amount);
      if (!Number.isInteger(id) || id <= 0) continue;
      if (!Number.isFinite(parsed) || parsed < 0) continue;
      normalized[String(id)] = Math.trunc(parsed);
    }
    if (Object.keys(normalized).length > 0) result[period] = normalized;
  }
  return result;
}

export function normalizeClubStoreProfile(input = {}) {
  const source = input && typeof input === "object" ? input : {};
  const items = new Map();
  for (const candidate of Array.isArray(source.items) ? source.items : []) {
    const goodsId = Number(candidate?.goodsId);
    const catalogItem = getClubStoreItem(goodsId);
    if (!catalogItem) continue;
    if (items.has(goodsId)) continue;
    const requested = Number(candidate?.targetQuantity);
    const targetQuantity = Number.isFinite(requested)
      ? Math.min(catalogItem.limit, Math.max(1, Math.trunc(requested || 1)))
      : catalogItem.limit;
    const rawMaxUnitPrice = candidate?.maxUnitPrice;
    const maxUnitPrice =
      rawMaxUnitPrice === null ||
      rawMaxUnitPrice === undefined ||
      rawMaxUnitPrice === ""
        ? Number.NaN
        : Number(rawMaxUnitPrice);
    items.set(goodsId, {
      goodsId,
      targetQuantity,
      maxUnitPrice:
        Number.isFinite(maxUnitPrice) && maxUnitPrice >= 0
          ? Math.trunc(maxUnitPrice)
          : null,
    });
  }
  return {
    version: CLUB_STORE_PROFILE_VERSION,
    enabled: source.enabled !== false,
    items: [...items.values()],
    currencyBudgets: normalizeCurrencyBudgets(source.currencyBudgets),
  };
}

export function normalizeClubStoreProfiles(input = {}) {
  const source = input && typeof input === "object" ? input : {};
  const profiles = {};
  for (const [accountId, profile] of Object.entries(source)) {
    const id = String(accountId || "").trim();
    if (!id) continue;
    profiles[id] = normalizeClubStoreProfile(profile);
  }
  return profiles;
}

export function resolveClubStoreProfile(
  profilesInput = {},
  accountId,
  { storeIds = null } = {},
) {
  const id = String(accountId || "").trim();
  const profiles = normalizeClubStoreProfiles(profilesInput);
  const hasProfile = Boolean(id && Object.hasOwn(profiles, id));
  const profile = hasProfile
    ? profiles[id]
    : normalizeClubStoreProfile({ items: [] });
  const allowedStoreIds = Array.isArray(storeIds)
    ? new Set(storeIds.map(Number))
    : null;
  if (!profile.enabled) {
    return { accountId: id, hasProfile, profile, targets: [] };
  }

  const targets = [];
  for (const configured of profile.items) {
    const catalogItem = getClubStoreItem(configured.goodsId);
    if (!catalogItem) continue;
    if (allowedStoreIds && !allowedStoreIds.has(catalogItem.storeId)) continue;
    if (
      configured.maxUnitPrice !== null &&
      catalogItem.unitPrice > configured.maxUnitPrice
    ) {
      continue;
    }
    targets.push({
      ...createClubStorePurchaseTarget(configured.goodsId, {
        targetQuantity: configured.targetQuantity,
        purchaseRemainingAtOnce: catalogItem.storeId === 4,
      }),
      maxUnitPrice: configured.maxUnitPrice,
    });
  }
  return { accountId: id, hasProfile, profile, targets };
}
