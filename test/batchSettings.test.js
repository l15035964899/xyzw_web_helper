import assert from "node:assert/strict";
import test from "node:test";
import {
  applyBatchSettingsToTask,
  normalizeBatchSettings,
} from "../render-backend/lib/batchSettings.js";

test("batch settings normalize execution values and preserve secrets", () => {
  const settings = normalizeBatchSettings({
    boxCount: 25,
    defaultBoxType: 9999,
    dreamPurchaseList: ["1-5", "1-5", "bad"],
    blackMarketPurchaseList: [{ itemId: 2002, discount: 50 }],
    receiverId: " 123 ",
    password: "secret",
  });
  assert.equal(settings.boxCount, 25);
  assert.equal(settings.defaultBoxType, 2005);
  assert.deepEqual(settings.dreamPurchaseList, ["1-5"]);
  assert.deepEqual(settings.blackMarketPurchaseList, [
    { itemId: 2002, discount: 10 },
  ]);
  assert.equal(settings.receiverId, "123");
  assert.equal(settings.password, "secret");
});

test("diamond boxes are accepted as a batch box type", () => {
  assert.equal(
    normalizeBatchSettings({ defaultBoxType: 2005 }).defaultBoxType,
    2005,
  );
});

test("task-specific options override NAS global settings", () => {
  const task = applyBatchSettingsToTask(
    {
      id: "task-a",
      options: { boxCount: 5, legionId: 88 },
    },
    { boxCount: 100, defaultBoxType: 2003 },
  );
  assert.equal(task.options.boxCount, 5);
  assert.equal(task.options.boxType, 2003);
  assert.equal(task.options.legionId, 88);
  assert.equal(task.options.weirdTowerMaxClimb, 400);
});

test("legacy weird tower limits migrate from 100 to the 400 maximum", () => {
  assert.equal(
    normalizeBatchSettings({ weirdTowerMaxClimb: 100 }).weirdTowerMaxClimb,
    400,
  );
  assert.equal(
    normalizeBatchSettings({ weirdTowerMaxClimb: 1000 }).weirdTowerMaxClimb,
    400,
  );
  assert.equal(
    normalizeBatchSettings({ weirdTowerMaxClimb: 250 }).weirdTowerMaxClimb,
    250,
  );
  assert.equal(
    applyBatchSettingsToTask(
      { id: "task-a", options: { weirdTowerMaxClimb: 100 } },
      { weirdTowerMaxClimb: 400 },
    ).options.weirdTowerMaxClimb,
    400,
  );
});

test("an explicitly empty dream list remains disabled", () => {
  const settings = normalizeBatchSettings({
    dreamPurchaseList: [],
    blackMarketPurchaseList: [],
  });
  assert.deepEqual(settings.dreamPurchaseList, []);
  assert.deepEqual(settings.blackMarketPurchaseList, []);
});

test("club store profiles are normalized and applied to scheduled tasks", () => {
  const settings = normalizeBatchSettings({
    clubStoreProfiles: {
      "account-a": {
        items: [
          { goodsId: 8, targetQuantity: 9 },
          { goodsId: 205, targetQuantity: 2 },
          { goodsId: 999 },
        ],
      },
    },
  });
  assert.deepEqual(settings.clubStoreProfiles["account-a"].items, [
    { goodsId: 8, targetQuantity: 1, maxUnitPrice: null },
    { goodsId: 205, targetQuantity: 2, maxUnitPrice: null },
  ]);

  const task = applyBatchSettingsToTask(
    { id: "task-a", options: {} },
    settings,
  );
  assert.equal(task.options.clubStoreProfiles["account-a"].items.length, 2);
});
