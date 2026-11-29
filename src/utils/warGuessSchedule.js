const DEFAULT_CLOSE_SECONDS = 19 * 3600 + 55 * 60;

function pad2(value) {
  return String(value).padStart(2, "0");
}

function localDateKey(date) {
  return `${date.getFullYear()}/${pad2(date.getMonth() + 1)}/${pad2(
    date.getDate(),
  )}`;
}

function secondsOfDay(date) {
  return date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
}

export function formatWarGuessCloseTime(seconds) {
  const value =
    Number.isFinite(Number(seconds)) && Number(seconds) >= 0
      ? Number(seconds)
      : DEFAULT_CLOSE_SECONDS;
  return `${pad2(Math.floor(value / 3600))}:${pad2(
    Math.floor((value % 3600) / 60),
  )}`;
}

export function getWarGuessCloseSeconds(schedule) {
  const fightTime = Number(schedule?.fightTime);
  return Number.isFinite(fightTime) && fightTime > 300
    ? fightTime - 300
    : DEFAULT_CLOSE_SECONDS;
}

export function findWarGuessFinalSchedule(now = new Date(), scheduleMap = {}) {
  const today = localDateKey(now);
  return (
    Object.values(scheduleMap).find(
      (item) =>
        Number(item?.stage) === 10 && String(item?.endDate || "") === today,
    ) || null
  );
}

export function findNextWarGuessFinalSchedule(
  now = new Date(),
  scheduleMap = {},
) {
  const today = localDateKey(now);
  return (
    Object.values(scheduleMap)
      .filter(
        (item) =>
          Number(item?.stage) === 10 &&
          item?.endDate &&
          String(item.endDate) > today,
      )
      .sort((left, right) =>
        String(left.endDate).localeCompare(String(right.endDate)),
      )[0] || null
  );
}

export function getWarGuessActivityState(now = new Date(), scheduleMap = {}) {
  const schedule = findWarGuessFinalSchedule(now, scheduleMap);
  if (!schedule) {
    const next = findNextWarGuessFinalSchedule(now, scheduleMap);
    if (!next) {
      return {
        isOpen: false,
        schedule: null,
        nextSchedule: null,
        closeSeconds: null,
        tip: "当前没有月赛赛程，暂时无法助威",
      };
    }
    const closeSeconds = getWarGuessCloseSeconds(next);
    return {
      isOpen: false,
      schedule: null,
      nextSchedule: next,
      closeSeconds,
      tip: `月赛助威仅在决赛日 ${next.endDate} ${formatWarGuessCloseTime(
        closeSeconds,
      )} 前开放`,
    };
  }

  const closeSeconds = getWarGuessCloseSeconds(schedule);
  const isOpen = secondsOfDay(now) < closeSeconds;
  return {
    isOpen,
    schedule,
    nextSchedule: null,
    closeSeconds,
    tip: isOpen
      ? ""
      : `月赛助威已截止（${schedule.endDate} ${formatWarGuessCloseTime(
          closeSeconds,
        )}）`,
  };
}
