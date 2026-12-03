import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeClubStoreProfile,
  normalizeClubStoreProfiles,
  resolveClubStoreProfile,
} from "../render-backend/lib/clubStoreProfiles.js";

test("club store profiles keep only valid catalog goods and unique ids", () => {
  const profile = normalizeClubStoreProfile({
    enabled: false,
    items: [
      { goodsId: 8, targetQuantity: 9, maxUnitPrice: 20 },
      { goodsId: 205, targetQuantity: 2 },
      { goodsId: 999, targetQuantity: 1 },
      { goodsId: 8, targetQuantity: 1 },
    ],
    currencyBudgets: {
      monthly: { 2101: 40, 1038: 4, bad: 3 },
      weekly: { 1019: 100 },
    },
  });

  assert.equal(profile.version, 2);
  assert.equal(Object.hasOwn(profile, "enabled"), false);
  assert.deepEqual(profile.items, [
    { goodsId: 8, targetQuantity: 1, maxUnitPrice: 20 },
    { goodsId: 205, targetQuantity: 2, maxUnitPrice: null },
  ]);
  assert.deepEqual(profile.currencyBudgets, {
    monthly: { 2101: 40, 1038: 4 },
    weekly: { 1019: 100 },
  });
});

test("per-account profiles resolve independent purchase targets", () => {
  const profiles = normalizeClubStoreProfiles({
    "account-a": { items: [{ goodsId: 8 }] },
    "account-b": {
      items: [
        { goodsId: 205, targetQuantity: 2 },
        { goodsId: 10, targetQuantity: 3 },
      ],
    },
    "account-c": { enabled: false, items: [{ goodsId: 9 }] },
  });

  assert.deepEqual(
    resolveClubStoreProfile(profiles, "account-a").targets.map(
      ({ goodsId, targetQuantity }) => ({ goodsId, targetQuantity }),
    ),
    [{ goodsId: 8, targetQuantity: 1 }],
  );
  assert.deepEqual(
    resolveClubStoreProfile(profiles, "account-b").targets.map(
      ({ goodsId, targetQuantity, purchaseRemainingAtOnce }) => ({
        goodsId,
        targetQuantity,
        purchaseRemainingAtOnce,
      }),
    ),
    [
      { goodsId: 205, targetQuantity: 2, purchaseRemainingAtOnce: true },
      { goodsId: 10, targetQuantity: 3, purchaseRemainingAtOnce: false },
    ],
  );
  assert.deepEqual(
    resolveClubStoreProfile(profiles, "account-c").targets.map(
      ({ goodsId }) => goodsId,
    ),
    [9],
  );
  assert.equal(Object.hasOwn(profiles["account-c"], "enabled"), false);
  assert.equal(
    resolveClubStoreProfile(profiles, "missing-account").targets.length,
    0,
  );
});

test("club store profiles remove goods whose catalogue price exceeds the limit", () => {
  const profiles = normalizeClubStoreProfiles({
    "account-a": {
      items: [
        { goodsId: 8, maxUnitPrice: 19 },
        { goodsId: 9, maxUnitPrice: 20 },
      ],
    },
  });
  assert.deepEqual(
    resolveClubStoreProfile(profiles, "account-a").targets.map(
      ({ goodsId }) => goodsId,
    ),
    [9],
  );
});

test("club store task scopes keep weekly and monthly targets independent", () => {
  const profiles = normalizeClubStoreProfiles({
    "account-a": {
      items: [
        { goodsId: 1 },
        { goodsId: 8 },
        { goodsId: 205 },
      ],
    },
  });

  assert.deepEqual(
    resolveClubStoreProfile(profiles, "account-a", {
      storeIds: [1],
    }).targets.map(({ goodsId }) => goodsId),
    [1],
  );
  assert.deepEqual(
    resolveClubStoreProfile(profiles, "account-a", {
      storeIds: [2, 3, 4],
    }).targets.map(({ goodsId }) => goodsId),
    [8, 205],
  );
});
