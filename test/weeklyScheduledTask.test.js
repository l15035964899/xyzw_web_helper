import assert from "node:assert/strict";
import test from "node:test";
import { isScheduledTaskAllowedInWeeklyWindow } from "../src/utils/weeklyScheduledTask.js";

const recruitWeek = {
  canClimbWeirdTower: false,
  canMaintainWeirdTower: false,
};

test("closed weekly windows hide pure weird-tower schedules", () => {
  assert.equal(
    isScheduledTaskAllowedInWeeklyWindow(
      { selectedTasks: ["climbWeirdTower"] },
      recruitWeek,
    ),
    false,
  );
  assert.equal(
    isScheduledTaskAllowedInWeeklyWindow(
      { selectedTasks: ["batchUseAndMergeItems"] },
      recruitWeek,
    ),
    false,
  );
});

test("mixed schedules remain visible when a normal task is allowed", () => {
  assert.equal(
    isScheduledTaskAllowedInWeeklyWindow(
      { selectedTasks: ["startBatch", "batchUseAndMergeItems"] },
      recruitWeek,
    ),
    true,
  );
});

test("aftercare keeps maintenance visible while hiding climbing", () => {
  const aftercare = {
    canClimbWeirdTower: false,
    canMaintainWeirdTower: true,
  };
  assert.equal(
    isScheduledTaskAllowedInWeeklyWindow(
      { selectedTasks: ["climbWeirdTower"] },
      aftercare,
    ),
    false,
  );
  assert.equal(
    isScheduledTaskAllowedInWeeklyWindow(
      { selectedTasks: ["batchUseAndMergeItems"] },
      aftercare,
    ),
    true,
  );
});

test("normal tasks and unknown weekly state are not hidden", () => {
  assert.equal(
    isScheduledTaskAllowedInWeeklyWindow(
      { selectedTasks: ["startBatch"] },
      recruitWeek,
    ),
    true,
  );
  assert.equal(
    isScheduledTaskAllowedInWeeklyWindow(
      { selectedTasks: ["climbWeirdTower"] },
      null,
    ),
    true,
  );
});
