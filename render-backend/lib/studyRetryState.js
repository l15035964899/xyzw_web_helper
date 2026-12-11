const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const STUDY_TARGET_CORRECT = 10;
export const STUDY_RETRY_CRON = "30 8 * * *";

function shiftedShanghaiDate(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) throw new Error("答题重试时间无效");
  return new Date(date.getTime() + SHANGHAI_OFFSET_MS);
}

export function getShanghaiDateKey(now = new Date()) {
  const date = shiftedShanghaiDate(now);
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

export function getShanghaiWeekKey(now = new Date()) {
  const shifted = shiftedShanghaiDate(now);
  const daysSinceMonday = (shifted.getUTCDay() + 6) % 7;
  const monday = new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ) -
      daysSinceMonday * DAY_MS,
  );
  return getShanghaiDateKey(new Date(monday.getTime() - SHANGHAI_OFFSET_MS));
}

export function getNextShanghaiDateKey(now = new Date()) {
  const shifted = shiftedShanghaiDate(now);
  const tomorrow = new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate() + 1,
    ),
  );
  return getShanghaiDateKey(new Date(tomorrow.getTime() - SHANGHAI_OFFSET_MS));
}

export function isStudyCompletedThisWeek(study, now = new Date()) {
  const maxCorrectNum = Number(study?.maxCorrectNum);
  const beginAt = Number(study?.beginTime) * 1000;
  if (
    maxCorrectNum < STUDY_TARGET_CORRECT ||
    !Number.isFinite(beginAt) ||
    beginAt <= 0
  ) {
    return false;
  }
  return getShanghaiWeekKey(new Date(beginAt)) === getShanghaiWeekKey(now);
}

function timestamp(value, fallback = null) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

function boundedAttempts(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.trunc(parsed));
}

export function normalizeStudyRetryRecord(
  input = {},
  token = null,
  now = new Date(),
) {
  const currentDateKey = getShanghaiDateKey(now);
  const currentWeekKey = getShanghaiWeekKey(now);
  const tokenId = String(token?.id || input.tokenId || input.id || "");
  if (!tokenId) throw new Error("答题重试状态缺少账号 ID");
  const tokenName = String(
    token?.name || input.tokenName || input.token_name || tokenId,
  );
  const stale = Boolean(input.weekKey && input.weekKey !== currentWeekKey);
  const completed =
    !stale &&
    input.completedWeekKey === currentWeekKey &&
    Boolean(input.completedAt);
  const sameAttemptDate = input.attemptDate === currentDateKey;
  const attemptsToday = sameAttemptDate
    ? boundedAttempts(input.attemptsToday)
    : 0;
  let status = completed ? "completed" : String(input.status || "pending");
  if (stale) status = "pending";
  const gameExhaustedToday =
    !completed &&
    sameAttemptDate &&
    /3100080|今日答题次数已用完/.test(String(input.lastError || ""));
  if (gameExhaustedToday) status = "waiting-next-day";
  const nextAttemptDate = completed
    ? null
    : gameExhaustedToday
      ? getNextShanghaiDateKey(now)
      : status === "waiting-next-day"
        ? input.nextAttemptDate || getNextShanghaiDateKey(now)
        : input.nextAttemptDate || currentDateKey;

  return {
    version: 1,
    tokenId,
    tokenName,
    weekKey: currentWeekKey,
    attemptDate: sameAttemptDate && !stale ? input.attemptDate : null,
    attemptsToday,
    maxCorrectNum: Math.max(0, Number(input.maxCorrectNum) || 0),
    status,
    nextAttemptDate,
    completedWeekKey: completed ? currentWeekKey : null,
    completedAt: completed ? timestamp(input.completedAt) : null,
    lastAttemptAt: timestamp(input.lastAttemptAt),
    lastError: String(input.lastError || ""),
    updatedAt: timestamp(input.updatedAt, new Date(now).toISOString()),
    stale,
  };
}

export class StudyRetryStateStore {
  constructor({ dataStore, now = () => new Date() } = {}) {
    this.dataStore = dataStore;
    this.now = now;
  }

  async list(now = this.now()) {
    const records = await this.dataStore?.listStudyRetryStates?.();
    return Object.values(records || {})
      .map((record) => normalizeStudyRetryRecord(record, null, now))
      .filter((record) => record.tokenId);
  }

  async get(token, now = this.now()) {
    const raw = await this.dataStore?.getStudyRetryState?.(token.id);
    return normalizeStudyRetryRecord(raw || {}, token, now);
  }

  async saveForToken(token, patch, now = this.now()) {
    const current = await this.get(token, now);
    const next = normalizeStudyRetryRecord(
      {
        ...current,
        ...patch,
        tokenId: token.id,
        tokenName: token.name || current.tokenName,
        updatedAt: new Date(now).toISOString(),
      },
      token,
      now,
    );
    const { stale: _stale, ...persisted } = next;
    await this.dataStore?.saveStudyRetryState?.(persisted);
    return next;
  }

  async sessionForToken(token) {
    const store = this;
    return {
      tokenId: String(token.id),
      tokenName: String(token.name || token.id),
      status(now = store.now()) {
        return store.get(token, now);
      },
      async reserveAttempt(now = store.now()) {
        const current = await store.get(token, now);
        if (current.status === "completed") {
          return { allowed: false, reason: "completed", state: current };
        }
        const attemptsToday = current.attemptsToday + 1;
        const state = await store.saveForToken(
          token,
          {
            weekKey: getShanghaiWeekKey(now),
            attemptDate: getShanghaiDateKey(now),
            attemptsToday,
            status: "running",
            nextAttemptDate: null,
            lastAttemptAt: new Date(now).toISOString(),
            lastError: "",
          },
          now,
        );
        return {
          allowed: true,
          attemptNumber: attemptsToday,
          state,
        };
      },
      async recordAttempt(
        { completed, maxCorrectNum, error = "" },
        now = store.now(),
      ) {
        return store.saveForToken(
          token,
          {
            maxCorrectNum,
            status: completed ? "completed" : "pending",
            nextAttemptDate: null,
            completedWeekKey: completed ? getShanghaiWeekKey(now) : null,
            completedAt: completed ? new Date(now).toISOString() : null,
            lastError: String(error || ""),
          },
          now,
        );
      },
      async recordError(error, now = store.now()) {
        return this.recordAttempt(
          {
            completed: false,
            maxCorrectNum: (await store.get(token, now)).maxCorrectNum,
            error,
          },
          now,
        );
      },
      async deferToNextDay(error = "", now = store.now()) {
        return store.saveForToken(
          token,
          {
            status: "waiting-next-day",
            nextAttemptDate: getNextShanghaiDateKey(now),
            lastError: String(error || ""),
          },
          now,
        );
      },
      async markCompleted(study, now = store.now()) {
        return this.recordAttempt(
          {
            completed: true,
            maxCorrectNum: Number(study?.maxCorrectNum) || 0,
          },
          now,
        );
      },
    };
  }

  async listDue(now = this.now()) {
    const currentDateKey = getShanghaiDateKey(now);
    return (await this.list(now)).filter(
      (record) =>
        !record.stale &&
        record.status !== "completed" &&
        (!record.nextAttemptDate || record.nextAttemptDate <= currentDateKey),
    );
  }
}
