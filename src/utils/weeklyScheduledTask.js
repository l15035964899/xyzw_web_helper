const CLIMB_WEIRD_TOWER_TASKS = new Set(["climbWeirdTower"]);
const MAINTAIN_WEIRD_TOWER_TASKS = new Set([
  "batchUseAndMergeItems",
  "batchClaimFreeEnergy",
  "batchUseItems",
  "batchMergeItems",
]);

/**
 * Check whether a scheduled task has at least one subtask that can run in the
 * current weekly activity window.
 * @param {object} task UI scheduled task.
 * @param {object|null} weeklyState Current weekly activity state.
 * @returns {boolean} Whether the task can contribute to an upcoming execution.
 */
export function isScheduledTaskAllowedInWeeklyWindow(task, weeklyState) {
  const taskKeys = Array.isArray(task?.selectedTasks) ? task.selectedTasks : [];
  const gatedKeys = taskKeys.filter(
    (key) =>
      CLIMB_WEIRD_TOWER_TASKS.has(key) || MAINTAIN_WEIRD_TOWER_TASKS.has(key),
  );
  if (gatedKeys.length === 0 || !weeklyState) return true;
  if (taskKeys.some((key) => !gatedKeys.includes(key))) return true;
  return gatedKeys.some(
    (key) =>
      (CLIMB_WEIRD_TOWER_TASKS.has(key) &&
        weeklyState.canClimbWeirdTower === true) ||
      (MAINTAIN_WEIRD_TOWER_TASKS.has(key) &&
        weeklyState.canMaintainWeirdTower === true),
  );
}
