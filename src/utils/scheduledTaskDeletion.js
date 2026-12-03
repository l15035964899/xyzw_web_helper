function normalizeTaskName(task) {
  const name = String(task?.name || "").trim();
  return name || "未命名任务";
}

function describeTaskSchedule(task) {
  if (task?.runType === "daily") {
    const runTime =
      task.runTime instanceof Date
        ? task.runTime.toLocaleTimeString("zh-CN", {
            timeZone: "Asia/Shanghai",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
        : String(task?.runTime || "").trim();
    return `每天 ${runTime || "未设置运行时间"}`;
  }

  const cronExpression = String(task?.cronExpression || "")
    .trim()
    .replace(/\s+/g, " ");
  return `Cron ${cronExpression || "未设置表达式"}`;
}

export function buildScheduledTaskDeleteConfirmation(task) {
  return {
    title: "删除定时任务",
    content: `确定删除定时任务“${normalizeTaskName(task)}”吗？执行时间：${describeTaskSchedule(
      task,
    )}。删除后不会删除游戏账号和账号数据。`,
    positiveText: "确认删除",
    negativeText: "取消",
  };
}

export function confirmScheduledTaskDeletion(task, { confirm, onConfirm }) {
  if (
    !task ||
    typeof confirm !== "function" ||
    typeof onConfirm !== "function"
  ) {
    return undefined;
  }

  return confirm({
    ...buildScheduledTaskDeleteConfirmation(task),
    onPositiveClick: () => onConfirm(task),
  });
}
