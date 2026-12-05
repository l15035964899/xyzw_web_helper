export const WEEKLY_ACTIVITY_TIMEZONE = "Asia/Shanghai";

export const WEEKLY_ACTIVITY_LABELS = Object.freeze({
  black_market: "江湖黑市",
  recruit: "招募周",
  box: "宝箱周",
  none: "无活动",
});

export const WEEKLY_ACTIVITY_KEYS = Object.freeze([
  "black_market",
  "recruit",
  "box",
]);

export const DEFAULT_WEEKLY_ACTIVITY_CONFIG = Object.freeze({
  timezone: WEEKLY_ACTIVITY_TIMEZONE,
  anchorAt: "2026-12-04T00:00:00+08:00",
  anchorWeek: "black_market",
  rotation: Object.freeze(["black_market", "recruit", "box"]),
  weekDays: 7,
  cycleDays: 21,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVITY_START_OFFSET_MS = 12 * 60 * 60 * 1000;

function positiveInteger(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function rotateRotationToAnchor(rotation, anchorWeek) {
  const index = rotation.indexOf(anchorWeek);
  if (index <= 0) return rotation;
  return [...rotation.slice(index), ...rotation.slice(0, index)];
}

export function normalizeWeeklyActivityConfig(value = {}) {
  const input =
    value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const anchorWeek = WEEKLY_ACTIVITY_KEYS.includes(input.anchorWeek)
    ? input.anchorWeek
    : DEFAULT_WEEKLY_ACTIVITY_CONFIG.anchorWeek;
  const configuredRotation = Array.isArray(input.rotation)
    ? input.rotation.filter(
        (key, index, values) =>
          WEEKLY_ACTIVITY_KEYS.includes(key) && values.indexOf(key) === index,
      )
    : [];
  const completeRotation = [...configuredRotation];
  for (const key of DEFAULT_WEEKLY_ACTIVITY_CONFIG.rotation) {
    if (!completeRotation.includes(key)) completeRotation.push(key);
  }
  const rotation = rotateRotationToAnchor(completeRotation, anchorWeek);
  const anchorAt =
    typeof input.anchorAt === "string" &&
    !Number.isNaN(Date.parse(input.anchorAt))
      ? new Date(input.anchorAt).toISOString()
      : DEFAULT_WEEKLY_ACTIVITY_CONFIG.anchorAt;
  const weekDays = positiveInteger(
    input.weekDays,
    DEFAULT_WEEKLY_ACTIVITY_CONFIG.weekDays,
  );

  return {
    timezone: WEEKLY_ACTIVITY_TIMEZONE,
    anchorAt,
    anchorWeek,
    rotation,
    weekDays,
    cycleDays: weekDays * rotation.length,
  };
}

function positiveModulo(value, divisor) {
  return ((value % divisor) + divisor) % divisor;
}

function isoAt(timestamp) {
  return new Date(timestamp).toISOString();
}

function phaseLabel(activityPhase, towerPhase) {
  if (activityPhase === "active") return "进行中";
  if (towerPhase === "aftercare") return "活动间歇 · 怪异塔收尾中";
  if (activityPhase === "gap") return "活动间歇";
  return "已关闭";
}

/**
 * Calculate the Shanghai weekly rotation and weird-tower windows.
 *
 * A rotation slot starts at Friday 00:00. The weekly activity itself opens at
 * Friday 12:00 and closes at the next Friday 00:00. The following 12 hours are
 * the weird-tower aftercare window when the previous slot was black market.
 */
export function calculateWeeklyActivityState(
  now = new Date(),
  configured = DEFAULT_WEEKLY_ACTIVITY_CONFIG,
) {
  const config = normalizeWeeklyActivityConfig(configured);
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(nowMs)) {
    throw new TypeError("周常状态计算时间无效");
  }

  const anchorMs = new Date(config.anchorAt).getTime();
  if (!Number.isFinite(anchorMs)) {
    throw new TypeError("周常轮换锚点无效");
  }
  const weekMs = config.weekDays * DAY_MS;
  const weekOffset = Math.floor((nowMs - anchorMs) / weekMs);
  const weekStartMs = anchorMs + weekOffset * weekMs;
  const weekEndMs = weekStartMs + weekMs;
  const activityStartMs = weekStartMs + ACTIVITY_START_OFFSET_MS;
  const rotationIndex = positiveModulo(weekOffset, config.rotation.length);
  const previousRotationIndex = positiveModulo(
    rotationIndex - 1,
    config.rotation.length,
  );
  const slotWeekKey = config.rotation[rotationIndex];
  const previousWeekKey = config.rotation[previousRotationIndex];
  const activityPhase =
    nowMs < activityStartMs ? "gap" : nowMs < weekEndMs ? "active" : "closed";
  const weekKey = activityPhase === "active" ? slotWeekKey : "none";
  const towerWeekKey =
    activityPhase === "active" && slotWeekKey === "black_market"
      ? "black_market"
      : activityPhase === "gap" && previousWeekKey === "black_market"
        ? "black_market"
        : "none";
  const towerPhase =
    activityPhase === "active" && towerWeekKey === "black_market"
      ? "climb"
      : activityPhase === "gap" && towerWeekKey === "black_market"
        ? "aftercare"
        : "closed";
  const towerWeekStartMs =
    towerPhase === "aftercare" ? weekStartMs - weekMs : weekStartMs;
  const towerClimbEndMs = towerWeekStartMs + weekMs;
  const towerMaintenanceEndMs = towerClimbEndMs + ACTIVITY_START_OFFSET_MS;
  const nextTransitionMs =
    activityPhase === "gap"
      ? activityStartMs
      : activityPhase === "active"
        ? weekEndMs
        : weekEndMs + ACTIVITY_START_OFFSET_MS;

  return {
    timezone: config.timezone,
    weekKey,
    weekLabel: WEEKLY_ACTIVITY_LABELS[weekKey],
    slotWeekKey,
    slotWeekLabel: WEEKLY_ACTIVITY_LABELS[slotWeekKey],
    previousWeekKey,
    previousWeekLabel: WEEKLY_ACTIVITY_LABELS[previousWeekKey],
    activityPhase,
    activityPhaseLabel: phaseLabel(activityPhase, towerPhase),
    towerWeekKey,
    towerWeekLabel: WEEKLY_ACTIVITY_LABELS[towerWeekKey],
    towerPhase,
    canClimbWeirdTower: towerPhase === "climb",
    canMaintainWeirdTower: towerPhase === "climb" || towerPhase === "aftercare",
    activityStartAt: activityPhase === "active" ? isoAt(activityStartMs) : null,
    activityEndAt: activityPhase === "active" ? isoAt(weekEndMs) : null,
    scheduledActivityStartAt: isoAt(activityStartMs),
    scheduledActivityEndAt: isoAt(weekEndMs),
    slotStartAt: isoAt(weekStartMs),
    slotEndAt: isoAt(weekEndMs),
    towerClimbEndAt: towerPhase === "closed" ? null : isoAt(towerClimbEndMs),
    towerMaintenanceEndAt:
      towerPhase === "closed" ? null : isoAt(towerMaintenanceEndMs),
    nextTransitionAt: isoAt(nextTransitionMs),
    source: "calculated",
    gameVerification: {
      status: "pending",
      matched: null,
      activityIds: [],
      tokenId: null,
      tokenName: null,
      periodKey: `${slotWeekKey}:${isoAt(weekStartMs)}`,
      verifiedAt: null,
      message: "",
    },
    updatedAt: isoAt(nowMs),
  };
}
