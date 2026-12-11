import {
  calculateWeeklyActivityState as calculateActivityState,
  DEFAULT_WEEKLY_ACTIVITY_CONFIG,
  normalizeWeeklyActivityConfig,
} from "../../src/utils/weeklyActivity.js";
import {
  detectWeeklyStoreState,
  getWeeklyActivityEntries,
} from "./weeklyStore.js";

export const WEIRD_TOWER_TASK_PHASES = Object.freeze({
  climbWeirdTower: "climb",
  batchUseAndMergeItems: "maintain",
  batchClaimFreeEnergy: "maintain",
  batchUseItems: "maintain",
  batchMergeItems: "maintain",
});

function samePeriod(left, right) {
  return (
    left?.periodKey &&
    right?.periodKey &&
    String(left.periodKey) === String(right.periodKey)
  );
}

function safeError(error) {
  return String(error?.message || error || "未知错误").slice(0, 500);
}

function weeklyGateLogSignature(taskId, skipped) {
  const reasons = skipped
    .map(({ key, reason }) => `${String(key)}=${String(reason)}`)
    .sort();
  return `${String(taskId)}:${reasons.join("|")}`;
}

function activityIdsFromResponse(response) {
  return [
    ...new Set(
      getWeeklyActivityEntries(response)
        .map((activity) => Number(activity?.id))
        .filter((id) => Number.isFinite(id) && id > 0),
    ),
  ].sort((left, right) => left - right);
}

export function verifyWeeklyActivityWithGame(
  calculated,
  response,
  { tokenId = null, tokenName = null, source = "game" } = {},
) {
  const activityIds = activityIdsFromResponse(response);
  const detected = detectWeeklyStoreState(response);
  if (calculated.activityPhase !== "active") {
    return {
      ...calculated,
      gameVerification: {
        ...calculated.gameVerification,
        status: "not_applicable",
        matched: null,
        activityIds,
        tokenId,
        tokenName,
        verifiedAt: new Date().toISOString(),
        message:
          calculated.towerPhase === "aftercare"
            ? "活动间歇，怪异塔按上一期黑市周收尾窗口运行"
            : "活动间歇，无需校验当前周常活动",
      },
      source: source === "game" ? "calculated+game" : `calculated+${source}`,
    };
  }

  const matched = Boolean(detected.supported && detected.active);
  const expectedMatched = matched && detected.key === calculated.weekKey;
  return {
    ...calculated,
    gameVerification: {
      ...calculated.gameVerification,
      status: expectedMatched ? "matched" : "mismatch",
      matched: expectedMatched,
      detectedWeekKey: detected.key || null,
      detectedWeekLabel: detected.label || "",
      activityIds,
      tokenId,
      tokenName,
      verifiedAt: new Date().toISOString(),
      message: expectedMatched
        ? `游戏活动与服务器周期一致：${calculated.weekLabel}`
        : `游戏活动与服务器周期不一致：服务器为${calculated.weekLabel}，游戏为${
            detected.label || "未识别活动"
          }`,
    },
    source: source === "game" ? "calculated+game" : `calculated+${source}`,
  };
}

export function weirdTowerGateReason(taskKey, state) {
  const phase = WEIRD_TOWER_TASK_PHASES[taskKey];
  if (!phase) return "";
  if (phase === "climb" && state.towerPhase === "aftercare") {
    return "怪异塔爬塔已结束，进入收尾期，跳过爬塔";
  }
  if (phase === "climb") {
    return state.weekKey === "black_market"
      ? "怪异塔爬塔窗口已关闭，跳过爬塔"
      : "当前不是江湖黑市周，跳过怪异塔爬塔";
  }
  if (state.towerPhase === "aftercare") {
    return "当前处于怪异塔收尾期，仅执行领取和合成";
  }
  return "当前不是江湖黑市周，跳过怪异塔领取、使用和合成";
}

export function getWeirdTowerTaskGate(taskKey, state) {
  const phase = WEIRD_TOWER_TASK_PHASES[taskKey];
  if (!phase) return { gated: false, allowed: true, reason: "" };
  const allowed =
    phase === "climb"
      ? Boolean(state?.canClimbWeirdTower)
      : Boolean(state?.canMaintainWeirdTower);
  return {
    gated: true,
    allowed,
    reason: allowed ? "" : weirdTowerGateReason(taskKey, state || {}),
  };
}

export function splitWeeklyTaskKeys(taskKeys, state) {
  const allowed = [];
  const skipped = [];
  for (const key of taskKeys || []) {
    const gate = getWeirdTowerTaskGate(key, state);
    if (gate.gated && !gate.allowed) skipped.push({ key, reason: gate.reason });
    else allowed.push(key);
  }
  return { allowed, skipped };
}

function mergePreviousVerification(calculated, previous) {
  let merged = calculated;
  if (
    !samePeriod(calculated.gameVerification, previous?.gameVerification) ||
    !previous?.gameVerification?.verifiedAt
  ) {
    if (
      previous?.weeklyGateLogs?.periodKey ===
      calculated.gameVerification.periodKey
    ) {
      merged = {
        ...merged,
        weeklyGateLogs: previous.weeklyGateLogs,
      };
    }
    return merged;
  }
  const previousStatus = previous.gameVerification.status;
  if (!(
    (calculated.activityPhase === "active" &&
      previousStatus === "not_applicable") ||
    (calculated.activityPhase !== "active" &&
      ["matched", "mismatch"].includes(previousStatus))
  )) {
    merged = {
      ...calculated,
      gameVerification: { ...previous.gameVerification },
      source: previous.source || calculated.source,
    };
  }
  if (
    previous?.weeklyGateLogs?.periodKey ===
    calculated.gameVerification.periodKey
  ) {
    merged = { ...merged, weeklyGateLogs: previous.weeklyGateLogs };
  }
  return merged;
}

export class WeeklyActivityStateStore {
  constructor({ dataStore, now = () => new Date() } = {}) {
    this.dataStore = dataStore;
    this.now = now;
  }

  async getConfig() {
    const stored = await this.dataStore?.getWeeklyActivityConfig?.();
    try {
      return normalizeWeeklyActivityConfig(
        stored || DEFAULT_WEEKLY_ACTIVITY_CONFIG,
      );
    } catch (error) {
      return normalizeWeeklyActivityConfig(DEFAULT_WEEKLY_ACTIVITY_CONFIG);
    }
  }

  async initialize(config = null) {
    const normalized = normalizeWeeklyActivityConfig(
      config || (await this.getConfig()),
    );
    await this.dataStore?.saveWeeklyActivityConfig?.(normalized);
    return this.snapshot({ persist: true });
  }

  async snapshot({ persist = true } = {}) {
    const config = await this.getConfig();
    const calculated = calculateActivityState(this.now(), config);
    const previous = await this.dataStore?.getWeeklyActivityState?.();
    const state = mergePreviousVerification(calculated, previous);
    if (persist) await this.dataStore?.saveWeeklyActivityState?.(state);
    return state;
  }

  async verify(
    response,
    { tokenId = null, tokenName = null, source = "game" } = {},
  ) {
    const current = await this.snapshot({ persist: false });
    const verified = verifyWeeklyActivityWithGame(current, response, {
      tokenId,
      tokenName,
      source,
    });
    await this.dataStore?.saveWeeklyActivityState?.(verified);
    return verified;
  }

  async verificationUnavailable(
    error,
    { tokenId = null, tokenName = null } = {},
  ) {
    const current = await this.snapshot({ persist: false });
    const unavailable = {
      ...current,
      gameVerification: {
        ...current.gameVerification,
        status: "unavailable",
        matched: null,
        tokenId,
        tokenName,
        verifiedAt: new Date().toISOString(),
        message: `游戏活动校验暂不可用：${safeError(error)}`,
      },
      source: "calculated+game-unavailable",
    };
    await this.dataStore?.saveWeeklyActivityState?.(unavailable);
    return unavailable;
  }

  async claimWeeklyGateSkipLog(taskId, skipped = []) {
    if (!Array.isArray(skipped) || skipped.length === 0) return false;
    const state = await this.snapshot({ persist: false });
    const periodKey = state.gameVerification?.periodKey;
    if (!periodKey) return true;
    const signature = weeklyGateLogSignature(taskId, skipped);
    const existing =
      state.weeklyGateLogs?.periodKey === periodKey &&
      Array.isArray(state.weeklyGateLogs.claimed)
        ? state.weeklyGateLogs.claimed
        : [];
    if (existing.includes(signature)) return false;
    const claimed = [...existing, signature].slice(-64);
    await this.dataStore?.saveWeeklyActivityState?.({
      ...state,
      weeklyGateLogs: {
        periodKey,
        claimed,
        updatedAt: new Date().toISOString(),
      },
    });
    return true;
  }
}
