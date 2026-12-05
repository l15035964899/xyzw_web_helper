const RESERVED_WINDOWS = Object.freeze([
  Object.freeze({
    weekday: "Sat",
    startMinute: 20 * 60,
    endMinute: 21 * 60,
    label: "周六盐场",
  }),
  Object.freeze({
    weekday: "Sun",
    startMinute: 20 * 60,
    endMinute: 20 * 60 + 30,
    label: "周日蟠桃",
  }),
]);

function shanghaiParts(date) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Shanghai",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .filter(({ type }) => type !== "literal")
      .map(({ type, value }) => [type, value]),
  );
  return {
    weekday: values.weekday,
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

/**
 * Return the remaining wait when automated tasks must yield accounts for a
 * salt-field or peach-garden reservation in Asia/Shanghai.
 */
export function getAccountReservedDelay(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  const nowMs = date.getTime();
  if (!Number.isFinite(nowMs)) {
    throw new TypeError("账号保留时间计算参数无效");
  }
  const parts = shanghaiParts(date);
  const minuteOfDay = parts.hour * 60 + parts.minute;
  const window = RESERVED_WINDOWS.find(
    (candidate) =>
      candidate.weekday === parts.weekday &&
      minuteOfDay >= candidate.startMinute &&
      minuteOfDay < candidate.endMinute,
  );
  if (!window) return { delayMs: 0, resumeAt: null, label: "" };

  const delayMs = Math.max(
    0,
    (window.endMinute - minuteOfDay) * 60_000 -
      parts.second * 1000 -
      date.getMilliseconds(),
  );
  return {
    delayMs,
    resumeAt: new Date(nowMs + delayMs),
    label: window.label,
  };
}
