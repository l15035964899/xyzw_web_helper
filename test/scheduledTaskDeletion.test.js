import assert from "node:assert/strict";
import test from "node:test";
import {
  buildScheduledTaskDeleteConfirmation,
  confirmScheduledTaskDeletion,
} from "../src/utils/scheduledTaskDeletion.js";

test("scheduled task deletion confirmation includes task name and schedule", () => {
  const daily = buildScheduledTaskDeleteConfirmation({
    name: "每日收菜",
    runType: "daily",
    runTime: "08:30",
  });
  assert.equal(daily.title, "删除定时任务");
  assert.match(daily.content, /每日收菜/);
  assert.match(daily.content, /每天 08:30/);
  assert.match(daily.content, /不会删除游戏账号和账号数据/);
  assert.equal(daily.negativeText, "取消");

  const cron = buildScheduledTaskDeleteConfirmation({
    name: "周末战斗",
    runType: "cron",
    cronExpression: "0   9 * * 6",
  });
  assert.match(cron.content, /Cron 0 9 \* \* 6/);
});

test("scheduled task deletion waits for confirmation before deleting", async () => {
  let confirmation;
  let deletedTaskId = null;
  const task = {
    id: "task-1",
    name: "晚间任务",
    runType: "daily",
    runTime: "22:00",
  };

  confirmScheduledTaskDeletion(task, {
    confirm: (options) => {
      confirmation = options;
    },
    onConfirm: async (confirmedTask) => {
      deletedTaskId = confirmedTask.id;
    },
  });

  assert.ok(confirmation);
  assert.equal(deletedTaskId, null);
  assert.match(confirmation.content, /晚间任务/);

  await confirmation.onPositiveClick();
  assert.equal(deletedTaskId, "task-1");
});
