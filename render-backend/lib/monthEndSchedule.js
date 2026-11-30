const AUTOMATIC_SOURCES = new Set(["nas-cron", "nas-scheduler", "nas-retry"]);
const MONTH_END_TASK_KEYS = new Set(["batchTopUpFish", "batchTopUpArena"]);

function shanghaiDateParts(now = new Date()) {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(now)
      .filter(({ type }) => type !== "literal")
      .map(({ type, value }) => [type, Number(value)]),
  );
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function shanghaiMonthEnd(year, month, hour = 12, minute = 0) {
  const day = daysInMonth(year, month);
  const value = [
    String(year).padStart(4, "0"),
    String(month).padStart(2, "0"),
    String(day).padStart(2, "0"),
  ].join("-");
  return new Date(
    `${value}T${String(hour).padStart(2, "0")}:${String(minute).padStart(
      2,
      "0",
    )}:00+08:00`,
  );
}

export function isMonthEndTopUpTask(taskKeys = []) {
  return taskKeys.some((key) => MONTH_END_TASK_KEYS.has(String(key)));
}

export function isShanghaiMonthEnd(now = new Date()) {
  const parts = shanghaiDateParts(now);
  return parts.day === daysInMonth(parts.year, parts.month);
}

export function shouldSkipMonthEndTask({
  taskKeys = [],
  source,
  now = new Date(),
} = {}) {
  return (
    AUTOMATIC_SOURCES.has(String(source || "")) &&
    isMonthEndTopUpTask(taskKeys) &&
    !isShanghaiMonthEnd(now)
  );
}

export function getNextMonthEndCronRun(cronExpression, now = new Date()) {
  const [minuteField, hourField] = String(cronExpression || "")
    .trim()
    .split(/\s+/);
  const minute = Number(minuteField);
  const hour = Number(hourField);
  if (
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59 ||
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23
  ) {
    return null;
  }

  const parts = shanghaiDateParts(now);
  let candidate = shanghaiMonthEnd(parts.year, parts.month, hour, minute);
  if (candidate.getTime() <= now.getTime()) {
    const nextMonth = parts.month === 12 ? 1 : parts.month + 1;
    const nextYear = parts.month === 12 ? parts.year + 1 : parts.year;
    candidate = shanghaiMonthEnd(nextYear, nextMonth, hour, minute);
  }
  return candidate;
}
