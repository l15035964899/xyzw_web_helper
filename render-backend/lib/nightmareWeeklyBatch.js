const SHANGHAI_TIME_ZONE = "Asia/Shanghai";
const DAY_MS = 24 * 60 * 60 * 1000;

function shanghaiDateParts(now) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: SHANGHAI_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return Object.fromEntries(
    formatter
      .formatToParts(now instanceof Date ? now : new Date(now))
      .filter((entry) => entry.type !== "literal")
      .map((entry) => [entry.type, Number(entry.value)]),
  );
}

export function getNightmareWeekKey(now = new Date()) {
  const { year, month, day } = shanghaiDateParts(now);
  const localDateAsUtc = Date.UTC(year, month - 1, day);
  const weekday = new Date(localDateAsUtc).getUTCDay();
  const daysSinceMonday = (weekday + 6) % 7;
  return new Date(localDateAsUtc - daysSinceMonday * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

export function getNightmareWeeklyBatchTaskId(weekKey) {
  return `nightmare-weekly-batch:${weekKey}`;
}

function teamStatusMap(teams, saved = {}) {
  return Object.fromEntries(
    (teams || []).map((team) => {
      const id = String(team.id);
      return [
        id,
        {
          id,
          name: team.name || id,
          status: saved[id]?.status || "pending",
          success: saved[id]?.success ?? null,
          updatedAt: saved[id]?.updatedAt || null,
          error: saved[id]?.error || null,
        },
      ];
    }),
  );
}

function lotteryAccountMap(saved = {}) {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  return Object.fromEntries(
    Object.entries(saved)
      .filter(
        ([tokenId, entry]) => tokenId && entry && typeof entry === "object",
      )
      .map(([tokenId, entry]) => [
        String(tokenId),
        {
          tokenId: String(tokenId),
          status: entry.status || (entry.success ? "completed" : "failed"),
          success: entry.success === true,
          attempts: Math.max(1, Number(entry.attempts) || 1),
          draws: Math.max(0, Number(entry.draws) || 0),
          warning: entry.warning || null,
          updatedAt: entry.updatedAt || null,
        },
      ]),
  );
}

export function normalizeNightmareWeeklyBatchState(
  saved,
  { teams, now = new Date() } = {},
) {
  const weekKey = getNightmareWeekKey(now);
  const taskId = getNightmareWeeklyBatchTaskId(weekKey);
  const sameWeek =
    saved?.mode === "weekly-batch" &&
    saved?.weekKey === weekKey &&
    saved?.taskId === taskId;
  if (!sameWeek) {
    return {
      taskId,
      id: taskId,
      mode: "weekly-batch",
      weekKey,
      status: "running",
      teams: teamStatusMap(teams),
      lotteryStatus: "pending",
      lotteryCompletedAt: null,
      lotteryAccounts: {},
      lotteryCooldownUntil: null,
      starChallengeStatus: "pending",
      starChallengeStartedAt: null,
      starChallengeCompletedAt: null,
      starChallengeErrors: false,
      updatedAt: new Date(now).toISOString(),
    };
  }
  return {
    ...saved,
    taskId,
    mode: "weekly-batch",
    weekKey,
    teams: teamStatusMap(teams, saved.teams),
    lotteryStatus: saved.lotteryStatus || "pending",
    lotteryCompletedAt: saved.lotteryCompletedAt || null,
    lotteryErrors: Boolean(saved.lotteryErrors),
    lotteryAccounts: lotteryAccountMap(saved.lotteryAccounts),
    lotteryCooldownUntil: saved.lotteryCooldownUntil || null,
    starChallengeStatus: saved.starChallengeStatus || "pending",
    starChallengeStartedAt: saved.starChallengeStartedAt || null,
    starChallengeCompletedAt: saved.starChallengeCompletedAt || null,
    starChallengeErrors: Boolean(saved.starChallengeErrors),
    updatedAt: new Date(now).toISOString(),
  };
}

export function updateNightmareWeeklyBatchTeam(
  state,
  teamId,
  status,
  { success = null, error = null, now = new Date() } = {},
) {
  const id = String(teamId);
  const timestamp = new Date(now).toISOString();
  return {
    ...state,
    teams: {
      ...(state?.teams || {}),
      [id]: {
        ...(state?.teams?.[id] || { id }),
        status,
        success,
        error,
        updatedAt: timestamp,
      },
    },
    updatedAt: timestamp,
  };
}

export function isNightmareWeeklyBatchComplete(state) {
  const teams = Object.values(state?.teams || {});
  return (
    teams.length > 0 &&
    teams.every((team) => team.status === "completed" && team.success === true)
  );
}

export function pendingNightmareWeeklyTeams(state) {
  return Object.values(state?.teams || {})
    .filter((team) => team.status !== "completed" || team.success !== true)
    .map((team) => team.name || team.id);
}

export function updateNightmareWeeklyBatchLotteryAccounts(
  state,
  results = [],
  { now = new Date(), clearCooldown = false } = {},
) {
  const timestamp = new Date(now).toISOString();
  const accounts = { ...(state?.lotteryAccounts || {}) };
  let cooldownUntilMs = clearCooldown
    ? 0
    : Date.parse(state?.lotteryCooldownUntil || "") || 0;
  for (const result of results) {
    const tokenId = String(result?.tokenId || result?.id || "");
    if (!tokenId) continue;
    accounts[tokenId] = {
      tokenId,
      status: result.success
        ? "completed"
        : result.rateLimited
          ? "rate-limited"
          : "failed",
      success: result.success === true,
      attempts: Math.max(0, Number(result.attempts) || 0),
      draws: Math.max(0, Number(result.draws) || 0),
      warning: result.warning || null,
      updatedAt: timestamp,
    };
    if (result.rateLimited) {
      const limitedAt = Number(result.rateLimitedAt) || Date.parse(timestamp);
      const retryAfterMs = Math.max(0, Number(result.retryAfterMs) || 0);
      cooldownUntilMs = Math.max(cooldownUntilMs, limitedAt + retryAfterMs);
    }
  }
  return {
    ...state,
    lotteryAccounts: accounts,
    lotteryStatus:
      state?.lotteryStatus === "pending" ? "in-progress" : state?.lotteryStatus,
    lotteryCooldownUntil:
      cooldownUntilMs > 0 ? new Date(cooldownUntilMs).toISOString() : null,
    updatedAt: timestamp,
  };
}

export function completedNightmareLotteryTokenIds(state) {
  return Object.values(state?.lotteryAccounts || {})
    .filter((entry) => entry?.success === true)
    .map((entry) => String(entry.tokenId || ""))
    .filter(Boolean);
}
