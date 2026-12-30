import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import cors from "cors";
/**
 * XYZW 游戏自动化后端 - Express + local/Supabase storage
 */
import dotenv from "dotenv";
import express from "express";
import cron from "node-cron";
import { getAccountReservedDelay } from "./lib/accountReservedTime.js";
import { createApiKeyMiddleware } from "./lib/apiKeyAuth.js";
import { createAppAuthMiddleware } from "./lib/appAuth.js";
import { applyBatchSettingsToTask } from "./lib/batchSettings.js";
import { getNextCronRun, previewCronExpression } from "./lib/cronSchedule.js";
import { createDataStore } from "./lib/dataStore.js";
import { GameClient } from "./lib/gameClient.js";
import {
  runArenaFights,
  runDailyTasks,
  runResetBottles,
  runXuanwuBlessing,
} from "./lib/gameTasks.js";
import { LineupExecutor, LineupRunStore } from "./lib/lineupExecutor.js";
import { createPreview } from "./lib/lineupPlanner.js";
import { normalizeTargetPreset } from "./lib/lineupSnapshot.js";
import { createLoginProxyMiddleware } from "./lib/loginProxy.js";
import { getShanghaiLogRetentionCutoff } from "./lib/logRetention.js";
import {
  normalizeClientTaskLog,
  sanitizeLogMessage,
} from "./lib/logSanitizer.js";
import { getMaintenanceDelay } from "./lib/maintenanceWindow.js";
import { ManualLeaseManager } from "./lib/manualLeaseManager.js";
import {
  getNextMonthEndCronRun,
  isMonthEndTopUpTask,
  shouldSkipMonthEndTask,
} from "./lib/monthEndSchedule.js";
import { createNativeTaskDefinitions } from "./lib/nativeBatchTasks.js";
import {
  DEFAULT_NIGHTMARE_LOTTERY_ACCOUNT_DELAY_MS,
  normalizeNightmareLotterySettings,
  runNightmareLottery,
  runNightmareLotteryAccounts,
} from "./lib/nightmareLottery.js";
import {
  getArenaFormationMap,
  getNightmareOperationRetryDelay,
  isNightmareRetryableError,
  NIGHTMARE_OPERATION_RETRY_LIMIT,
  NIGHTMARE_PREPARATION_ATTEMPTS,
  NightmareRunner,
  shouldPauseForCrossWeek,
} from "./lib/nightmareRunner.js";
import { NightmareSequenceGate } from "./lib/nightmareSequenceGate.js";
import {
  createNightmareSequenceState,
  findNightmareCrossWeekReplacement,
  getNightmareSequenceGroups,
  NightmareSequenceStateStore,
  promoteNightmareCrossWeekTeam,
} from "./lib/nightmareSequenceState.js";
import {
  getNightmareTeam,
  getNightmareTeamAccountIds,
  nightmareMemberMatchesRole,
  normalizeNightmareSettings,
  validateNightmareSettings,
  validateNightmareTeam,
} from "./lib/nightmareSettings.js";
import {
  getNightmareStarAccountIds,
  normalizeNightmareStarSettings,
  runNightmareStarChallenge,
} from "./lib/nightmareStarChallenge.js";
import {
  completedNightmareLotteryTokenIds,
  getNightmareWeeklyBatchTaskId,
  isNightmareWeeklyBatchComplete,
  normalizeNightmareWeeklyBatchState,
  pendingNightmareWeeklyTeams,
  updateNightmareWeeklyBatchLotteryAccounts,
  updateNightmareWeeklyBatchTeam,
} from "./lib/nightmareWeeklyBatch.js";
import { PushSessionManager } from "./lib/pushSessionManager.js";
import {
  expectedRoleIdFromToken,
  findDuplicateExpectedRoles,
  verifyTokenRoleIdentity,
} from "./lib/roleIdentity.js";
import { StudyQuestionReviewStore } from "./lib/studyQuestionReview.js";
import {
  getShanghaiDateKey,
  getShanghaiWeekKey,
  STUDY_RETRY_CRON,
  StudyRetryStateStore,
} from "./lib/studyRetryState.js";
import {
  createFailedTaskRetryScheduler,
  DEFERRED_LEGACY_FOLLOWUP_DELAY_MS,
} from "./lib/taskRetry.js";
import { TokenLockQueue } from "./lib/tokenLockQueue.js";
import {
  createTokenRefreshManager,
  refreshCredentialAndUpdateToken,
} from "./lib/tokenRefresh.js";
import {
  splitWeeklyTaskKeys,
  WeeklyActivityStateStore,
  WEIRD_TOWER_TASK_PHASES,
} from "./lib/weeklyActivityState.js";

dotenv.config();
process.env.TZ = process.env.TZ || "Asia/Shanghai";
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ==================== 工具函数 ====================
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function withTimeout(promise, timeoutMs, label) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label || "操作"}超时`)),
      timeoutMs,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function shanghaiDateKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function isNightmareSequenceStartWindow(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Shanghai",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return (
    parts.weekday === "Sun" &&
    Number(parts.hour) === 23 &&
    Number(parts.minute) >= 50
  );
}

const app = express();
const REDACTED_SECRET = "[REDACTED]";
app.use(createLoginProxyMiddleware());
if (process.env.CORS_ORIGIN) {
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN.split(",")
        .map((value) => value.trim())
        .filter(Boolean),
    }),
  );
}
app.use(express.json({ limit: "2mb" }));

// ==================== 数据存储 ====================
const dataStore = createDataStore(process.env);
const weeklyActivityStateStore = new WeeklyActivityStateStore({ dataStore });
const studyRetryStateStore = new StudyRetryStateStore({ dataStore });
const studyQuestionReviewStore = new StudyQuestionReviewStore({ dataStore });

// ==================== 任务定义 ====================
const LEGACY_TASK_DEFINITIONS = {
  signIn: {
    name: "签到",
    commands: [{ cmd: "system_signinreward", params: {} }],
  },
  claimHangup: {
    name: "领取挂机奖励",
    commands: [{ cmd: "system_claimhangupreward", params: {} }],
  },
  claimDaily: {
    name: "领取日常奖励",
    commands: [{ cmd: "task_claimdailyreward", params: { rewardId: 0 } }],
  },
  claimDailyPoint: {
    name: "领取每日积分",
    commands: [{ cmd: "task_claimdailypoint", params: { taskId: 1 } }],
  },
  climbTower: {
    name: "爬塔领奖励",
    commands: [
      { cmd: "tower_getinfo", params: {} },
      { cmd: "tower_claimreward", params: {} },
    ],
  },
  climbWeirdTower: {
    name: "怪异塔",
    commands: [
      { cmd: "evotower_getinfo", params: {} },
      { cmd: "evotower_claimreward", params: {} },
    ],
  },
  arenaFight: {
    name: "竞技场",
    run: runArenaFights,
  },
  claimMail: {
    name: "领取邮件附件",
    commands: [{ cmd: "mail_claimallattachment", params: { category: 0 } }],
  },
  legacyHangup: {
    name: "功法挂机",
    commands: [
      { cmd: "legacy_getinfo", params: {} },
      { cmd: "legacy_claimhangup", params: {} },
    ],
  },
  batchLegacyClaim: {
    name: "领取功法残卷",
    commands: [{ cmd: "legacy_claimhangup", params: {} }],
  },
  heroRecruit: {
    name: "武将招募",
    commands: [
      {
        cmd: "hero_recruit",
        params: { byClub: false, recruitNumber: 1, recruitType: 3 },
      },
    ],
  },
  studyGame: {
    name: "学习问答",
    commands: [{ cmd: "study_startgame", params: {} }],
  },
  genieSweep: {
    name: "灯神",
    commands: [{ cmd: "genie_sweep", params: { genieId: 1 } }],
  },
  openBox: {
    name: "开箱",
    commands: [{ cmd: "item_openbox", params: { itemId: 2001, number: 10 } }],
  },
  legionSignIn: {
    name: "军团签到",
    commands: [
      { cmd: "legion_getinfo", params: {} },
      { cmd: "legion_signin", params: {} },
    ],
  },
  bossTower: {
    name: "咸王宝库",
    commands: [
      { cmd: "bosstower_getinfo", params: {} },
      { cmd: "bosstower_startboss", params: {} },
      { cmd: "bosstower_startbox", params: {} },
    ],
  },
  mergeBox: {
    name: "合并魔盒",
    commands: [
      { cmd: "mergebox_getinfo", params: {} },
      { cmd: "mergebox_claimfreeenergy", params: {} },
      { cmd: "mergebox_openbox", params: {} },
    ],
  },
  resetBottles: {
    name: "重置罐子",
    run: runResetBottles,
  },
  batchlingguanzi: {
    name: "领取盐罐",
    commands: [{ cmd: "bottlehelper_claim", params: {} }],
  },
  store_purchase: {
    name: "黑市采购",
    commands: [{ cmd: "store_purchase", params: {} }],
  },
  collection_claimfreereward: {
    name: "珍宝阁免费领取",
    commands: [{ cmd: "collection_claimfreereward", params: {} }],
  },
  batchXuanwuBlessing: {
    name: "玄武赐福",
    run: runXuanwuBlessing,
  },
  dailyBundle: {
    name: "一键日常",
    run: runDailyTasks,
  },
};

for (const definition of Object.values(LEGACY_TASK_DEFINITIONS)) {
  definition.hiddenFromPicker = true;
  definition.group = "legacy";
}

const TASK_DEFINITIONS = {
  ...LEGACY_TASK_DEFINITIONS,
  ...createNativeTaskDefinitions(),
};

function redactTaskSecret(task) {
  if (!task?.options?.securityPassword) return task;
  return {
    ...task,
    options: {
      ...task.options,
      securityPassword: REDACTED_SECRET,
    },
  };
}

// ==================== 日志存储 ====================
const LOG_MAX = 500;
const logs = [];

function addLog(level, category, message, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    category,
    message,
    ...meta,
  };
  logs.unshift(entry);
  if (logs.length > LOG_MAX) logs.pop();
  console.log(`[${level}] [${category}] ${message}`, meta);
}

// ==================== Token 加载 ====================
async function loadTokens() {
  try {
    const data = await dataStore.listTokens({ enabledOnly: true });
    addLog("INFO", "store", `加载${data.length}个tokens`);
    return data;
  } catch (error) {
    addLog("ERROR", "store", "加载tokens失败", {
      error: error.message,
    });
    return [];
  }
}

function parseTaskKeys(task) {
  let taskKeys = task?.selected_tasks;
  if (typeof taskKeys === "string") {
    try {
      taskKeys = JSON.parse(taskKeys);
    } catch {
      taskKeys = [];
    }
  }
  if ((!Array.isArray(taskKeys) || taskKeys.length === 0) && task?.task_type) {
    taskKeys = [task.task_type];
  }
  return Array.isArray(taskKeys) ? taskKeys : [];
}

function validateNightmareSequenceCron(task, cronExpression) {
  if (
    !parseTaskKeys(task).includes("nightmareChallenge") ||
    String(cronExpression || "") === "50 23 * * 0"
  ) {
    return null;
  }
  return "自动十殿序列固定为每周日 23:50，请使用 Cron: 50 23 * * 0";
}

function gameClientForToken(token) {
  let tokenData;
  try {
    tokenData =
      typeof token.token === "string" && token.token.startsWith("{")
        ? JSON.parse(token.token)
        : {
            roleToken: token.token,
            roleId: token.roleId,
            sessId: token.sessId,
            connId: token.connId,
            isRestore: token.isRestore,
          };
  } catch (error) {
    throw new Error(`Token解析失败: ${token.name} (${error.message})`);
  }
  tokenData.name = token.name;
  return new GameClient(tokenData, token.ws_url);
}

function disconnectNightmareClients(clients) {
  for (const client of clients?.values?.() || []) {
    try {
      client.disconnect();
    } catch {
      // Best effort during cleanup.
    }
  }
}

function isNightmareCleanupUncertain(error) {
  return (
    Boolean(error?.cleanupUncertain) ||
    /未能确认|无法确认|队伍仍在|队伍不存在/.test(
      String(error?.message || error),
    )
  );
}

async function connectTokenClientWithBinRepair(
  token,
  { onRepair = null } = {},
) {
  let client = gameClientForToken(token);
  try {
    await client.connect(15_000);
    return { token, client, repaired: false };
  } catch (initialError) {
    client.disconnect();
    const repairedToken = await repairTokenIdentityFromCredential(token);
    client = gameClientForToken(repairedToken);
    await client.connect(15_000);
    await onRepair?.(repairedToken, initialError);
    return { token: repairedToken, client, repaired: true };
  }
}

async function connectNightmareClients(
  tokens,
  { addTaskRunLog, runId, source, leaderOnly = false, leaderTokenId = "" },
) {
  const clients = new Map(
    leaderOnly
      ? tokens.map((token) => [String(token.id), gameClientForToken(token)])
      : [],
  );
  const tokensById = new Map(tokens.map((token) => [String(token.id), token]));
  const connectTokens = leaderOnly
    ? tokens.filter((token) => String(token.id) === String(leaderTokenId))
    : tokens;
  if (connectTokens.length === 0) {
    throw new Error("跨周恢复缺少队长账号，无法重新连接");
  }
  const connectionResults = await Promise.allSettled(
    connectTokens.map(async (token) => {
      const connected = await connectTokenClientWithBinRepair(token, {
        onRepair: async (repairedToken, initialError) => {
          await addTaskRunLog?.(
            `${token.name}: 首次连接失败，已使用服务器 BIN 重新登录并重连（${initialError.message}）`,
            {
              type: "warning",
              taskType: "tokenRefresh",
              token: repairedToken,
              runId,
              source,
            },
          );
        },
      });
      return connected;
    }),
  );
  for (const result of connectionResults) {
    if (result.status === "fulfilled") {
      clients.set(String(result.value.token.id), result.value.client);
    }
  }
  const failed = connectTokens.filter(
    (token) => !clients.get(String(token.id))?.connected,
  );
  if (failed.length > 0) {
    disconnectNightmareClients(clients);
    throw new Error(
      `以下账号连接失败：${failed.map((token) => token.name).join("、")}`,
    );
  }

  const seenRoles = new Map();
  try {
    for (const token of connectTokens) {
      let activeToken = token;
      let client = clients.get(String(token.id));
      let response = await client.sendWithPromise(
        "role_getroleinfo",
        {},
        12_000,
      );
      let identity;
      try {
        identity = verifyTokenRoleIdentity(activeToken, response);
      } catch (error) {
        if (!error.roleIdentityMismatch) throw error;
        await addTaskRunLog?.(
          `${activeToken.name}: 角色身份异常，正在使用服务器 BIN 自动修复`,
          {
            type: "warning",
            taskType: "roleIdentity",
            token: activeToken,
            runId,
            source,
          },
        );
        client.disconnect();
        clients.delete(String(activeToken.id));
        activeToken = await repairTokenIdentityFromCredential(activeToken);
        tokensById.set(String(activeToken.id), activeToken);
        client = gameClientForToken(activeToken);
        await client.connect(15_000);
        clients.set(String(activeToken.id), client);
        response = await client.sendWithPromise("role_getroleinfo", {}, 12_000);
        identity = verifyTokenRoleIdentity(activeToken, response);
      }
      if (!identity.checked) continue;
      const duplicate = seenRoles.get(identity.actualRoleId);
      if (duplicate) {
        throw new Error(
          `${activeToken.name} 实际角色 ${identity.actualRoleId} 与 ${duplicate.name} 重复`,
        );
      }
      seenRoles.set(identity.actualRoleId, activeToken);
      await dataStore
        .updateToken?.(activeToken.id, {
          expected_role_id: identity.expectedRoleId,
          last_verified_role_id: identity.actualRoleId,
          role_identity_verified_at: new Date().toISOString(),
          role_identity_error: null,
        })
        .catch(() => {});
      await addTaskRunLog?.(
        `${activeToken.name}: 角色身份校验通过（${identity.actualRoleId}）`,
        {
          type: "success",
          taskType: "roleIdentity",
          token: activeToken,
          runId,
          source,
        },
      );
    }
    return { clients, tokensById };
  } catch (error) {
    disconnectNightmareClients(clients);
    throw error;
  }
}

function createNightmareSequenceStore(
  savedState,
  { taskId, teams, arenaFormations },
) {
  const resumable =
    savedState?.mode === "sequence" &&
    Array.isArray(savedState.teamSnapshots) &&
    savedState.teamSnapshots.length > 0 &&
    !["completed", "stopped", "stopped-after-cleanup"].includes(
      savedState.phase,
    );
  const initialState = resumable
    ? savedState
    : createNightmareSequenceState({
        taskId,
        teams,
        arenaFormations,
      });
  if (!Object.keys(initialState.arenaFormations || {}).length) {
    initialState.arenaFormations = { ...arenaFormations };
  }
  return new NightmareSequenceStateStore({
    taskId,
    state: initialState,
    saveState: async (state) => {
      await dataStore.saveNightmareRunState?.({
        ...state,
        taskId,
      });
    },
  });
}

async function connectNightmareTeamForSequence(
  team,
  { addTaskRunLog, runId, source, leaderOnly = false },
) {
  const accountIds = new Set(
    getNightmareTeamAccountIds(team).map((tokenId) => String(tokenId)),
  );
  const leaderTokenId = String(team.leaderTokenId);
  await tokenRefreshManager.run({
    tokenIds: leaderOnly ? [leaderTokenId] : [...accountIds],
  });
  const allTokens = await dataStore.listTokens({ enabledOnly: true });
  const teamTokens = allTokens.filter((token) =>
    accountIds.has(String(token.id)),
  );
  if (teamTokens.length !== accountIds.size) {
    const found = new Set(teamTokens.map((token) => String(token.id)));
    const missing = [...accountIds].filter((id) => !found.has(id));
    throw new Error(`十殿队伍账号不存在或已停用：${missing.join(", ")}`);
  }
  return connectNightmareClients(teamTokens, {
    addTaskRunLog,
    runId,
    source,
    leaderOnly,
    leaderTokenId,
  });
}

async function runNightmareSequenceTeamOnce({
  task,
  team,
  stateStore,
  arenaFormations,
  addTaskRunLog,
  runId,
  source,
}) {
  const teamId = String(team.id);
  const tracker = stateStore.snapshot().teams[teamId] || {};
  const initialChallengeState = tracker.challengeState ||
    stateStore.snapshot().teams[teamId]?.challengeState || {
      taskId: task.id,
      teamId,
    };
  const resumeCrossWeek = initialChallengeState.phase === "paused-cross-week";
  let clients = new Map();
  let runner = null;
  await stateStore.updateTeam(teamId, {
    status: "running",
    error: null,
    resumeAt: null,
  });
  await addTaskRunLog(`十殿序列开始队伍“${team.name}”`, {
    type: "info",
    taskType: "nightmareSequenceTeam",
    runId,
    source,
  });

  const connect = async ({ leaderOnly = resumeCrossWeek } = {}) => {
    const connected = await connectNightmareTeamForSequence(team, {
      addTaskRunLog,
      runId,
      source,
      leaderOnly,
    });
    clients = connected.clients;
    return connected;
  };

  try {
    const connected = await connect({ leaderOnly: resumeCrossWeek });
    runner = new NightmareRunner({
      clients: connected.clients,
      tokens: connected.tokensById,
      arenaFormations,
      log: (message, type = "info") => {
        void addTaskRunLog(message, {
          type,
          taskType: "nightmare",
          runId,
          source,
        });
      },
    });
    const result = await runner.runChallenge(team, {
      state: initialChallengeState,
      saveState: async (state) => {
        await stateStore.updateTeam(teamId, {
          status: state.phase === "paused-cross-week" ? "paused" : "running",
          challengeState: state,
          resumeAt: state.resumeAt || null,
        });
      },
      onPause: async (state) => {
        disconnectNightmareClients(clients);
        clients = new Map();
        await stateStore.updateTeam(teamId, {
          status: "paused",
          challengeState: state,
          resumeAt: state.resumeAt || null,
        });
        const snapshot = stateStore.snapshot();
        const crossWeekTeams = snapshot.teamSnapshots.filter((entry) =>
          Boolean(entry.crossWeek),
        );
        const unfinished = crossWeekTeams.filter(
          (entry) =>
            !["completed", "skipped"].includes(
              snapshot.teams[String(entry.id)]?.status,
            ),
        );
        if (
          unfinished.length > 0 &&
          unfinished.every(
            (entry) => snapshot.teams[String(entry.id)]?.status === "paused",
          )
        ) {
          await stateStore.update((current) => {
            if (current.phase !== "blocked-cleanup") {
              current.phase = "paused-cross-week";
              current.resumeAt = state.resumeAt || null;
              current.blockedTeamId = null;
            }
          });
        }
        await addTaskRunLog(`队伍“${team.name}”已断开连接，等待跨周继续`, {
          type: "info",
          taskType: "nightmareCrossWeek",
          runId,
          source,
        });
      },
      onResume: async () => {
        await stateStore.updateTeam(teamId, {
          status: "running",
          resumeAt: null,
        });
        await stateStore.update((current) => {
          if (current.phase === "blocked-cleanup") return;
          current.phase = "running";
          current.resumeAt = null;
          current.blockedTeamId = null;
        });
        const resumed = await connect({ leaderOnly: true });
        return resumed.clients;
      },
      restoreFormationsOnComplete: false,
      preparationMaxAttempts: NIGHTMARE_PREPARATION_ATTEMPTS,
    });
    await stateStore.updateTeam(teamId, {
      status: "completed",
      success: Boolean(result.success),
      error: null,
      challengeState: null,
      resumeAt: null,
    });
    await addTaskRunLog(
      `十殿序列队伍“${team.name}”结束：${
        result.success ? "挑战成功" : "配置次数已用完"
      }`,
      {
        type: result.success ? "success" : "warning",
        taskType: "nightmareSequenceTeam",
        runId,
        source,
      },
    );
    return { teamId, ...result };
  } catch (error) {
    if (error.preparationExhausted) {
      const cleanupUncertain =
        Boolean(error.cleanupUncertain) || !runner?.teamCleanupConfirmed;
      const cleanupUncertainTokenIds = cleanupUncertain
        ? getNightmareTeamAccountIds(team).map(String)
        : [];
      await stateStore.updateTeam(teamId, {
        status: "skipped",
        success: false,
        error: error.message,
        challengeState: null,
        resumeAt: null,
        preparationAttempts:
          Number(error.preparationAttempts) || NIGHTMARE_PREPARATION_ATTEMPTS,
        cleanupUncertain,
        cleanupUncertainTokenIds,
      });
      await addTaskRunLog(
        `十殿序列队伍“${team.name}”准备 ${error.preparationAttempts || NIGHTMARE_PREPARATION_ATTEMPTS} 次仍失败，已跳过并继续后续队伍${
          cleanupUncertain
            ? "；队伍解散仍未确认，涉及账号将在阵容恢复时跳过"
            : ""
        }：${error.message}`,
        {
          type: cleanupUncertain ? "error" : "warning",
          taskType: "nightmareSequenceTeam",
          runId,
          source,
        },
      );
      return {
        teamId,
        success: false,
        skipped: true,
        retryable: false,
        error: error.message,
        preparationAttempts:
          Number(error.preparationAttempts) || NIGHTMARE_PREPARATION_ATTEMPTS,
        cleanupUncertain,
      };
    }
    const cleanupConfirmed =
      Boolean(runner?.teamCleanupConfirmed) ||
      (!runner?.roomId && !runner?.teamId);
    if (
      cleanupConfirmed &&
      !error.cleanupUncertain &&
      !isNightmareCleanupUncertain(error)
    ) {
      await stateStore.updateTeam(teamId, {
        status: "skipped",
        success: false,
        error: error.message,
        challengeState: null,
        resumeAt: null,
        cleanupUncertain: false,
        cleanupUncertainTokenIds: [],
      });
      await addTaskRunLog(
        `十殿序列队伍“${team.name}”本次尝试异常中止，但已确认没有残留队伍：${error.message}`,
        {
          type: "warning",
          taskType: "nightmareSequenceTeam",
          runId,
          source,
        },
      );
      return {
        teamId,
        success: false,
        skipped: true,
        retryable: isNightmareRetryableError(error),
        error: error.message,
        cleanupUncertain: false,
      };
    }
    const cleanupUncertain = isNightmareCleanupUncertain(error);
    await stateStore.updateTeam(teamId, {
      status: cleanupUncertain ? "blocked" : "aborted",
      success: false,
      error: error.message,
    });
    await stateStore.setPhase(
      cleanupUncertain ? "blocked-cleanup" : "stopped",
      {
        blockedTeamId: cleanupUncertain ? teamId : null,
        blockedReason: cleanupUncertain ? error.message : null,
        resumeAt: null,
      },
    );
    throw error;
  } finally {
    disconnectNightmareClients(clients);
  }
}

async function runNightmareSequenceTeam(options) {
  const { team, stateStore, addTaskRunLog, runId, source } = options;
  let lastResult = null;
  for (
    let attempt = 1;
    attempt <= NIGHTMARE_OPERATION_RETRY_LIMIT + 1;
    attempt += 1
  ) {
    const result = await runNightmareSequenceTeamOnce(options);
    if (result.success || !result.retryable) {
      if (result.success && attempt > 1) {
        await stateStore.updateTeam(team.id, {
          retryAttempts: attempt - 1,
          retryExhausted: false,
        });
        await addTaskRunLog(
          `十殿序列队伍“${team.name}”在第 ${attempt - 1}/${NIGHTMARE_OPERATION_RETRY_LIMIT} 次自动重试后恢复成功`,
          {
            type: "success",
            taskType: "nightmareSequenceRetry",
            runId,
            source,
          },
        );
      }
      return { ...result, retryAttempts: Math.max(0, attempt - 1) };
    }
    lastResult = result;
    if (attempt > NIGHTMARE_OPERATION_RETRY_LIMIT) break;
    const retryAttempt = attempt;
    const delayMs = getNightmareOperationRetryDelay(retryAttempt);
    await stateStore.updateTeam(team.id, {
      status: "retrying",
      success: false,
      error: result.error || "临时故障",
      challengeState: null,
      retryAttempts: retryAttempt,
      retryExhausted: false,
    });
    await addTaskRunLog(
      `十殿序列队伍“${team.name}”临时故障，${Math.ceil(delayMs / 1000)} 秒后自动重试（${retryAttempt}/${NIGHTMARE_OPERATION_RETRY_LIMIT}）：${result.error || "未知错误"}`,
      {
        type: "warning",
        taskType: "nightmareSequenceRetry",
        runId,
        source,
      },
    );
    await sleep(delayMs);
  }
  await stateStore.updateTeam(team.id, {
    status: "skipped",
    success: false,
    error: lastResult?.error || "自动重试已耗尽",
    challengeState: null,
    resumeAt: null,
    cleanupUncertain: false,
    cleanupUncertainTokenIds: [],
    retryAttempts: NIGHTMARE_OPERATION_RETRY_LIMIT,
    retryExhausted: true,
  });
  await addTaskRunLog(
    `十殿序列队伍“${team.name}”连续 ${NIGHTMARE_OPERATION_RETRY_LIMIT} 次自动重试仍失败，停止本队并继续其余队伍：${lastResult?.error || "未知错误"}`,
    {
      type: "error",
      taskType: "nightmareSequenceRetry",
      runId,
      source,
    },
  );
  return {
    ...(lastResult || {
      teamId: String(team.id),
      success: false,
      skipped: true,
    }),
    retryAttempts: NIGHTMARE_OPERATION_RETRY_LIMIT,
    retryExhausted: true,
  };
}

async function restoreNightmareSequenceFormationsOnce({
  stateStore,
  addTaskRunLog,
  runId,
  source,
}) {
  const state = stateStore.snapshot();
  const uncertainTokenIds = new Set(
    state.teamSnapshots.flatMap((team) =>
      state.teams?.[String(team.id)]?.cleanupUncertain
        ? getNightmareTeamAccountIds(team).map(String)
        : [],
    ),
  );
  const cleanlyFinishedTokenIds = new Set(
    state.teamSnapshots.flatMap((team) => {
      const teamState = state.teams?.[String(team.id)];
      return teamState?.status === "completed" ||
        (teamState?.status === "skipped" && !teamState?.cleanupUncertain)
        ? getNightmareTeamAccountIds(team).map(String)
        : [];
    }),
  );
  const cleanupUncertainTokenIds = [
    ...new Set(
      [...uncertainTokenIds].filter(
        (tokenId) => !cleanlyFinishedTokenIds.has(tokenId),
      ),
    ),
  ];
  const unresolved = new Set(cleanupUncertainTokenIds);
  const accountIds = [
    ...new Set(
      state.teamSnapshots.flatMap((team) =>
        getNightmareTeamAccountIds(team).map(String),
      ),
    ),
  ].filter((tokenId) => !unresolved.has(tokenId));
  if (accountIds.length === 0) {
    return {
      success: true,
      restored: [],
      failed: [],
      targets: {},
      skippedTokenIds: cleanupUncertainTokenIds,
    };
  }
  const accountSet = new Set(accountIds);
  await tokenRefreshManager.run({ tokenIds: accountIds });
  const allTokens = await dataStore.listTokens({ enabledOnly: true });
  const targetTokens = allTokens.filter((token) =>
    accountSet.has(String(token.id)),
  );
  const connected = await connectNightmareClients(targetTokens, {
    addTaskRunLog,
    runId,
    source,
  });
  const runner = new NightmareRunner({
    clients: connected.clients,
    tokens: connected.tokensById,
    arenaFormations:
      state.arenaFormations || getArenaFormationMap(targetTokens),
    log: (message, type = "info") => {
      void addTaskRunLog(message, {
        type,
        taskType: "nightmareRestore",
        runId,
        source,
      });
    },
  });
  try {
    return {
      ...(await runner.restoreFormations()),
      skippedTokenIds: cleanupUncertainTokenIds,
    };
  } finally {
    disconnectNightmareClients(connected.clients);
  }
}

async function restoreNightmareSequenceFormations(options) {
  const { addTaskRunLog, runId, source } = options;
  for (
    let attempt = 1;
    attempt <= NIGHTMARE_OPERATION_RETRY_LIMIT + 1;
    attempt += 1
  ) {
    try {
      const result = await restoreNightmareSequenceFormationsOnce(options);
      return { ...result, retryAttempts: Math.max(0, attempt - 1) };
    } catch (error) {
      if (
        !isNightmareRetryableError(error) ||
        attempt > NIGHTMARE_OPERATION_RETRY_LIMIT
      )
        throw error;
      const delayMs = getNightmareOperationRetryDelay(attempt);
      await addTaskRunLog(
        `十殿阵容恢复临时失败，${Math.ceil(delayMs / 1000)} 秒后自动重试（${attempt}/${NIGHTMARE_OPERATION_RETRY_LIMIT}）：${error.message}`,
        {
          type: "warning",
          taskType: "nightmareRestoreRetry",
          runId,
          source,
        },
      );
      await sleep(delayMs);
    }
  }
  throw new Error("十殿阵容恢复重试未产生结果");
}

async function runNightmareSequence({
  task,
  teams,
  arenaFormations,
  addTaskRunLog,
  runId,
  source,
  onTeamCompleted = null,
}) {
  const savedState = (await dataStore.getNightmareRunState?.(task.id)) || null;
  const stateStore = createNightmareSequenceStore(savedState, {
    taskId: task.id,
    teams,
    arenaFormations,
  });
  const initialState = stateStore.snapshot();
  await stateStore.setPhase("running", {
    blockedTeamId: null,
    blockedReason: null,
  });
  await addTaskRunLog(
    `十殿序列启动，队伍顺序：${initialState.teamSnapshots
      .map((team) => `${team.name}${team.crossWeek ? "（跨周）" : ""}`)
      .join(" → ")}`,
    {
      type: "info",
      taskType: "nightmareSequence",
      runId,
      source,
    },
  );

  const runTeam = (team) =>
    runNightmareSequenceTeam({
      task,
      team,
      stateStore,
      arenaFormations: stateStore.snapshot().arenaFormations,
      addTaskRunLog,
      runId,
      source,
    });
  const notifyTeamCompleted = async (team, result) => {
    if (!result?.success || typeof onTeamCompleted !== "function") return;
    try {
      await onTeamCompleted(team, result);
    } catch (error) {
      await addTaskRunLog(
        `十殿队伍“${team.name}”完成后的即时寻宝异常，后续统一补抽会继续处理：${error.message}`,
        {
          type: "warning",
          taskType: "nightmareAutoLottery",
          runId,
          source,
        },
      );
    }
  };

  const promoteReleasedCrossWeekAnchor = async () => {
    const snapshot = stateStore.snapshot();
    const now = new Date();
    const candidate = findNightmareCrossWeekReplacement(snapshot, {
      canPromote: (team) =>
        shouldPauseForCrossWeek(
          { ...team, crossWeek: true, forceCrossWeek: false },
          8,
          now,
        ),
    });
    if (!candidate) return null;
    const previous = snapshot.teamSnapshots
      .filter(
        (team) =>
          team.crossWeek &&
          ["completed", "skipped"].includes(
            snapshot.teams?.[String(team.id)]?.status,
          ),
      )
      .at(-1);
    let promoted = null;
    await stateStore.update((state) => {
      promoted = promoteNightmareCrossWeekTeam(state, candidate.id, {
        promotedFrom: previous?.id || null,
        at: now,
      });
    });
    if (!promoted) return null;
    await addTaskRunLog(
      `跨周锚点顺延：队伍“${previous?.name || "前序跨周队伍"}”已${
        snapshot.teams?.[String(previous?.id)]?.success ? "完成" : "跳过"
      }，由队伍“${promoted.name}”接管跨周；本队在第 8 层将暂停至新一周零点`,
      {
        type: "warning",
        taskType: "nightmareCrossWeek",
        runId,
        source,
      },
    );
    return promoted;
  };

  while (true) {
    let crossWeekTeams = getNightmareSequenceGroups(
      stateStore.snapshot(),
    ).crossWeek;
    if (crossWeekTeams.length === 0) {
      const promoted = await promoteReleasedCrossWeekAnchor();
      if (!promoted) break;
      crossWeekTeams = [promoted];
    }
    const crossWeekResults = await Promise.allSettled(
      crossWeekTeams.map(runTeam),
    );
    for (let index = 0; index < crossWeekResults.length; index += 1) {
      const result = crossWeekResults[index];
      if (result.status === "fulfilled") {
        await notifyTeamCompleted(crossWeekTeams[index], result.value);
      }
    }
    const crossWeekFailure = crossWeekResults.find(
      (result) => result.status === "rejected",
    );
    if (crossWeekFailure) {
      throw crossWeekFailure.reason;
    }
  }

  const sequentialTeams = getNightmareSequenceGroups(
    stateStore.snapshot(),
  ).sequential;
  for (const team of sequentialTeams) {
    const result = await runTeam(team);
    await notifyTeamCompleted(team, result);
  }

  const beforeRestore = stateStore.snapshot();
  const incomplete = Object.values(beforeRestore.teams).filter(
    (team) => !["completed", "skipped"].includes(team.status),
  );
  if (incomplete.length > 0) {
    throw new Error(
      `十殿序列仍有未完成队伍：${incomplete
        .map((team) => team.name || team.id)
        .join("、")}`,
    );
  }
  await addTaskRunLog("十殿序列全部队伍结束，开始统一恢复竞技场阵容", {
    type: "info",
    taskType: "nightmareRestore",
    runId,
    source,
  });
  const restore = await restoreNightmareSequenceFormations({
    stateStore,
    addTaskRunLog,
    runId,
    source,
  });
  const failedTeams = beforeRestore.teamSnapshots
    .filter((team) => !beforeRestore.teams[String(team.id)]?.success)
    .map((team) => team.name);
  const success = failedTeams.length === 0 && restore.success;
  await stateStore.setPhase("completed", {
    success,
    failedTeams,
    restore,
    completedAt: new Date().toISOString(),
    blockedTeamId: null,
    blockedReason: null,
  });
  await addTaskRunLog(
    `十殿序列完成：${beforeRestore.teamSnapshots.length} 支队伍，${
      failedTeams.length ? `挑战未成功：${failedTeams.join("、")}；` : ""
    }阵容恢复 ${restore.restored.length}/${Object.keys(restore.targets || {}).length}${
      restore.skippedTokenIds?.length
        ? `，${restore.skippedTokenIds.length} 个解散未确认账号跳过`
        : ""
    }`,
    {
      type: success ? "success" : "warning",
      taskType: "taskCompleted",
      runId,
      source,
    },
  );
  return {
    success,
    failedTeams,
    restore,
    state: stateStore.snapshot(),
  };
}

async function runNightmareLotteryAfterChallenge({
  teams,
  tokenIds = null,
  lotterySettings,
  addTaskRunLog,
  runId,
  source,
  completedTokenIds = [],
  maxRounds,
  stopOnRateLimit = true,
  accountDelayMs = DEFAULT_NIGHTMARE_LOTTERY_ACCOUNT_DELAY_MS,
  initialDelayMs = 0,
  startMessage = "",
}) {
  const settings = normalizeNightmareLotterySettings(lotterySettings);
  if (!settings.enabled)
    return { skipped: true, hadErrors: false, accounts: [] };
  const requestedTokenIds = [
    ...new Set(
      (Array.isArray(tokenIds) && tokenIds.length > 0
        ? tokenIds
        : (teams || []).flatMap((team) => getNightmareTeamAccountIds(team))
      ).map(String),
    ),
  ].filter(Boolean);
  if (requestedTokenIds.length === 0)
    return { skipped: true, hadErrors: false, accounts: [] };
  const completedSet = new Set(completedTokenIds.map(String));
  const accountIds = requestedTokenIds.filter(
    (tokenId) => !completedSet.has(tokenId),
  );
  if (accountIds.length === 0) {
    return {
      skipped: true,
      alreadyCompleted: true,
      hadErrors: false,
      accounts: [],
    };
  }
  const accountSet = new Set(accountIds);
  const allTokens = await dataStore.listTokens();
  const tokens = allTokens.filter((token) => accountSet.has(String(token.id)));
  const foundIds = new Set(tokens.map((token) => String(token.id)));
  const missingTokenIds = accountIds.filter(
    (tokenId) => !foundIds.has(tokenId),
  );
  if (missingTokenIds.length > 0) {
    await addTaskRunLog(
      `十殿寻宝有 ${missingTokenIds.length} 个账号不存在或已停用，已跳过`,
      {
        type: "warning",
        taskType: "nightmareAutoLottery",
        runId,
        source,
      },
    );
  }
  if (tokens.length === 0) {
    return {
      skipped: missingTokenIds.length === 0,
      hadErrors: missingTokenIds.length > 0,
      accounts: [],
      missingTokenIds,
    };
  }
  await addTaskRunLog(
    startMessage ||
      `十殿挑战结束，开始为 ${tokens.length} 个账号领取本周铃铛并自动寻宝`,
    {
      type: "info",
      taskType: "nightmareAutoLottery",
      runId,
      source,
    },
  );
  const accounts = await runNightmareLotteryAccounts({
    accounts: tokens,
    maxRounds,
    stopOnRateLimit,
    accountDelayMs,
    initialDelayMs,
    runAccount: async (token) => {
      let client = null;
      try {
        const connected = await connectTokenClientWithBinRepair(token, {
          onRepair: async (repairedToken, initialError) => {
            await addTaskRunLog(
              `${token.name}: 寻宝连接失败，已使用服务器 BIN 重新登录（${initialError.message}）`,
              {
                type: "warning",
                taskType: "nightmareAutoLottery",
                token: repairedToken,
                runId,
                source,
              },
            );
          },
        });
        client = connected.client;
        const expectedRoleId = expectedRoleIdFromToken(connected.token);
        return await runNightmareLottery(
          (cmd, params, timeout) =>
            client.sendWithPromise(cmd, params, timeout),
          {
            roleId: Number(expectedRoleId || connected.token.roleId) || 0,
            expectedRoleId,
            maxDraws: settings.maxDraws,
            log: (message, type = "info") => {
              void addTaskRunLog(`${connected.token.name}: ${message}`, {
                type,
                taskType: "nightmareAutoLottery",
                token: connected.token,
                runId,
                source,
              });
            },
          },
        );
      } catch (error) {
        await addTaskRunLog(
          `${token.name}: 十殿自动寻宝失败：${error.message}`,
          {
            type: "error",
            taskType: "nightmareAutoLottery",
            token,
            runId,
            source,
          },
        );
        throw error;
      } finally {
        client?.disconnect();
      }
    },
    onRetry: async ({
      accounts: retryAccounts,
      round,
      delayMs,
      rateLimitedCount = 0,
    }) => {
      const reason =
        rateLimitedCount > 0
          ? `${rateLimitedCount} 个账号因服务器限流待重试`
          : `${retryAccounts.length} 个账号遇到临时错误待重试`;
      await addTaskRunLog(
        `十殿寻宝本轮结束，${reason}；等待 ${Math.ceil(delayMs / 1000)} 秒冷却后执行第 ${round} 轮补跑：${retryAccounts.map((token) => token.name).join("、")}`,
        {
          type: "warning",
          taskType: "nightmareAutoLotteryRetry",
          runId,
          source,
        },
      );
    },
  });
  const hadErrors =
    missingTokenIds.length > 0 || accounts.some((account) => !account.success);
  return {
    skipped: false,
    hadErrors,
    accounts,
    missingTokenIds,
  };
}

async function runNightmareTeamLotteryEarly({
  team,
  weeklyTeams = [team],
  lotterySettings,
  addTaskRunLog,
  runId,
  source,
}) {
  const settings = normalizeNightmareLotterySettings(lotterySettings);
  if (!settings.enabled)
    return { skipped: true, hadErrors: false, accounts: [] };
  const batch = await loadNightmareWeeklyBatch(
    weeklyTeams.length > 0 ? weeklyTeams : [team],
  );
  const cooldownUntilMs = Date.parse(batch.lotteryCooldownUntil || "");
  if (Number.isFinite(cooldownUntilMs) && cooldownUntilMs > Date.now()) {
    await addTaskRunLog(
      `十殿队伍“${team.name}”已完成；服务器限流冷却还剩 ${Math.ceil((cooldownUntilMs - Date.now()) / 1000)} 秒，本队先行暂存，稍后统一补抽`,
      {
        type: "warning",
        taskType: "nightmareAutoLottery",
        runId,
        source,
      },
    );
    return {
      skipped: true,
      deferredByCooldown: true,
      hadErrors: false,
      accounts: [],
      batch,
    };
  }
  const completedTokenIds = completedNightmareLotteryTokenIds(batch);
  const teamTokenIds = getNightmareTeamAccountIds(team);
  if (teamTokenIds.every((id) => completedTokenIds.includes(String(id)))) {
    return {
      skipped: true,
      alreadyCompleted: true,
      hadErrors: false,
      accounts: [],
      batch,
    };
  }
  const lottery = await runNightmareLotteryAfterChallenge({
    teams: [team],
    lotterySettings: settings,
    addTaskRunLog,
    runId,
    source,
    completedTokenIds,
    maxRounds: 1,
    stopOnRateLimit: true,
    accountDelayMs: DEFAULT_NIGHTMARE_LOTTERY_ACCOUNT_DELAY_MS,
    startMessage: `十殿队伍“${team.name}”挑战完成，立即为该队成员领取本周铃铛并自动寻宝`,
  });
  if (lottery.accounts.length > 0) {
    await saveNightmareWeeklyBatch(
      updateNightmareWeeklyBatchLotteryAccounts(batch, lottery.accounts),
    );
  }
  return { ...lottery, batch };
}

async function runNightmareStarChallengeAfterSequence({
  teams,
  starChallengeSettings,
  addTaskRunLog,
  runId,
  source,
}) {
  const settings = normalizeNightmareStarSettings(starChallengeSettings);
  if (!settings.challengeEnabled && !settings.autoClaim && !settings.autoDraw) {
    return { skipped: true, hadErrors: false, accounts: [] };
  }
  const accountIds = getNightmareStarAccountIds(teams);
  if (accountIds.length === 0) {
    return { skipped: true, hadErrors: false, accounts: [] };
  }
  const accountSet = new Set(accountIds);
  const tokens = (await dataStore.listTokens({ enabledOnly: true })).filter(
    (token) => accountSet.has(String(token.id)),
  );
  const foundIds = new Set(tokens.map((token) => String(token.id)));
  const missingIds = accountIds.filter((tokenId) => !foundIds.has(tokenId));
  await addTaskRunLog(
    `十殿三队全部完成，开始为 ${tokens.length} 个去重账号执行星级挑战`,
    {
      type: missingIds.length > 0 ? "warning" : "info",
      taskType: "nightmareStarChallenge",
      runId,
      source,
    },
  );
  if (missingIds.length > 0) {
    await addTaskRunLog(
      `十殿星级挑战有 ${missingIds.length} 个账号不存在或已停用，将跳过`,
      {
        type: "warning",
        taskType: "nightmareStarChallenge",
        runId,
        source,
      },
    );
  }

  const accounts = [];
  let hadErrors = missingIds.length > 0;
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < tokens.length) {
      const token = tokens[nextIndex];
      nextIndex += 1;
      let client = null;
      try {
        const connected = await connectTokenClientWithBinRepair(token, {
          onRepair: async (repairedToken, initialError) => {
            await addTaskRunLog(
              `${token.name}: 星级挑战连接失败，已使用服务器 BIN 重新登录（${initialError.message}）`,
              {
                type: "warning",
                taskType: "nightmareStarChallenge",
                token: repairedToken,
                runId,
                source,
              },
            );
          },
        });
        client = connected.client;
        const expectedRoleId = expectedRoleIdFromToken(connected.token);
        const result = await runNightmareStarChallenge(
          (cmd, params, timeout) =>
            client.sendWithPromise(cmd, params, timeout),
          {
            roleId: Number(expectedRoleId || connected.token.roleId) || 0,
            expectedRoleId,
            settings,
            log: (message, type = "info") => {
              void addTaskRunLog(`${connected.token.name}: ${message}`, {
                type,
                taskType: "nightmareStarChallenge",
                token: connected.token,
                runId,
                source,
              });
            },
          },
        );
        accounts.push({
          tokenId: connected.token.id,
          name: connected.token.name,
          success: result.success,
          status: result.status,
          totalStars: result.state?.totalStars ?? null,
          summary: result.summary,
        });
        if (!result.success) hadErrors = true;
      } catch (error) {
        hadErrors = true;
        accounts.push({
          tokenId: token.id,
          name: token.name,
          success: false,
          status: "error",
          warning: error.message,
        });
        await addTaskRunLog(
          `${token.name}: 十殿星级挑战失败：${error.message}`,
          {
            type: "error",
            taskType: "nightmareStarChallenge",
            token,
            runId,
            source,
          },
        );
      } finally {
        client?.disconnect();
      }
    }
  };
  const workerCount = Math.min(
    NIGHTMARE_STAR_AUTOMATION_CONCURRENCY,
    tokens.length,
  );
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  const succeeded = accounts.filter((account) => account.success).length;
  await addTaskRunLog(
    `十殿星级挑战结束：成功 ${succeeded}/${tokens.length}，失败 ${
      tokens.length - succeeded
    }${missingIds.length > 0 ? `，另有 ${missingIds.length} 个账号未找到` : ""}`,
    {
      type: hadErrors ? "warning" : "success",
      taskType: "nightmareStarChallenge",
      runId,
      source,
    },
  );
  return {
    skipped: false,
    hadErrors,
    accounts,
    missingIds,
  };
}

async function loadNightmareWeeklyBatch(teams) {
  const allRuns = (await dataStore.listNightmareRunStates?.()) || {};
  const weekKey = normalizeNightmareWeeklyBatchState(null, {
    teams,
  }).weekKey;
  const taskId = getNightmareWeeklyBatchTaskId(weekKey);
  return normalizeNightmareWeeklyBatchState(allRuns[taskId], { teams });
}

async function saveNightmareWeeklyBatch(state) {
  const saved = await dataStore.saveNightmareRunState?.(state);
  return saved || state;
}

async function setNightmareWeeklyBatchTeams(
  teams,
  updates,
  { preserveLottery = true } = {},
) {
  let state = await loadNightmareWeeklyBatch(teams);
  for (const update of updates) {
    state = updateNightmareWeeklyBatchTeam(
      state,
      update.teamId,
      update.status,
      {
        success: update.success ?? null,
        error: update.error || null,
      },
    );
  }
  if (!preserveLottery) {
    state = {
      ...state,
      lotteryStatus: "pending",
      lotteryCompletedAt: null,
    };
  }
  return saveNightmareWeeklyBatch(state);
}

async function maybeRunNightmareWeeklyLottery({
  teams,
  lotterySettings,
  addTaskRunLog,
  runId,
  source,
}) {
  let batch = await loadNightmareWeeklyBatch(teams);
  if (!isNightmareWeeklyBatchComplete(batch)) {
    const pending = pendingNightmareWeeklyTeams(batch);
    await addTaskRunLog(
      `本周十殿尚未全部完成，暂不自动寻宝；待完成队伍：${pending.join("、") || "无"}`,
      {
        type: "info",
        taskType: "nightmareAutoLottery",
        runId,
        source,
      },
    );
    return { skipped: true, pending, batch };
  }
  if (batch.lotteryCompletedAt && !batch.lotteryErrors) {
    await addTaskRunLog(
      "本周全部十殿队伍已完成，自动寻宝此前已执行，跳过重复任务",
      {
        type: "info",
        taskType: "nightmareAutoLottery",
        runId,
        source,
      },
    );
    return { skipped: true, alreadyCompleted: true, batch };
  }
  if (batch.lotteryCompletedAt && batch.lotteryErrors) {
    await addTaskRunLog(
      "本周十殿寻宝上次仍有失败账号，继续读取账号状态并补跑剩余免费次数",
      {
        type: "warning",
        taskType: "nightmareAutoLottery",
        runId,
        source,
      },
    );
  }
  batch = await saveNightmareWeeklyBatch({
    ...batch,
    lotteryStatus: "running",
    lotteryStartedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const completedTokenIds = completedNightmareLotteryTokenIds(batch);
  const cooldownUntilMs = Date.parse(batch.lotteryCooldownUntil || "");
  const initialDelayMs =
    Number.isFinite(cooldownUntilMs) && cooldownUntilMs > Date.now()
      ? cooldownUntilMs - Date.now()
      : 0;
  if (initialDelayMs > 0) {
    await addTaskRunLog(
      `服务器仍处于十殿寻宝限流冷却，等待 ${Math.ceil(initialDelayMs / 1000)} 秒后再补抽；已完成的 ${completedTokenIds.length} 个账号不会重复请求`,
      {
        type: "warning",
        taskType: "nightmareAutoLotteryRetry",
        runId,
        source,
      },
    );
  }
  const lottery = await runNightmareLotteryAfterChallenge({
    teams,
    lotterySettings,
    addTaskRunLog,
    runId,
    source,
    completedTokenIds,
    initialDelayMs,
  });
  const stillRateLimited = lottery.accounts.some(
    (account) => account.rateLimited,
  );
  if (lottery.accounts.length > 0 || completedTokenIds.length > 0) {
    batch = await saveNightmareWeeklyBatch(
      updateNightmareWeeklyBatchLotteryAccounts(batch, lottery.accounts, {
        clearCooldown: !stillRateLimited,
      }),
    );
  }
  const completedAt = new Date().toISOString();
  batch = await saveNightmareWeeklyBatch({
    ...batch,
    lotteryStatus: lottery.hadErrors ? "completed-with-errors" : "completed",
    lotteryCompletedAt: completedAt,
    lotteryErrors: lottery.hadErrors,
    updatedAt: completedAt,
  });
  return { ...lottery, batch };
}

async function maybeRunNightmareStarWeeklyChallenge({
  teams,
  starChallengeSettings,
  addTaskRunLog,
  runId,
  source,
}) {
  let batch = await loadNightmareWeeklyBatch(teams);
  if (!isNightmareWeeklyBatchComplete(batch)) {
    const pending = pendingNightmareWeeklyTeams(batch);
    await addTaskRunLog(
      `本周十殿尚未全部成功完成，暂不执行星级挑战；待完成队伍：${pending.join("、") || "无"}`,
      {
        type: "info",
        taskType: "nightmareStarChallenge",
        runId,
        source,
      },
    );
    return { skipped: true, hadErrors: false, pending, batch };
  }
  if (batch.starChallengeCompletedAt) {
    await addTaskRunLog("本周十殿星级挑战此前已执行，跳过重复挑战与抽奖", {
      type: "info",
      taskType: "nightmareStarChallenge",
      runId,
      source,
    });
    return { skipped: true, alreadyCompleted: true, batch };
  }

  const startedAt = new Date().toISOString();
  batch = await saveNightmareWeeklyBatch({
    ...batch,
    starChallengeStatus: "running",
    starChallengeStartedAt: startedAt,
    starChallengeErrors: false,
    updatedAt: startedAt,
  });

  let starChallenge;
  try {
    starChallenge = await runNightmareStarChallengeAfterSequence({
      teams,
      starChallengeSettings,
      addTaskRunLog,
      runId,
      source,
    });
  } catch (error) {
    starChallenge = {
      skipped: false,
      hadErrors: true,
      accounts: [],
      error: error.message,
    };
    await addTaskRunLog(`十殿星级挑战执行异常：${error.message}`, {
      type: "error",
      taskType: "nightmareStarChallenge",
      runId,
      source,
    });
  }

  const completedAt = new Date().toISOString();
  batch = await saveNightmareWeeklyBatch({
    ...batch,
    starChallengeStatus: starChallenge.hadErrors
      ? "completed-with-errors"
      : "completed",
    starChallengeCompletedAt: completedAt,
    starChallengeErrors: Boolean(starChallenge.hadErrors),
    updatedAt: completedAt,
  });
  return { ...starChallenge, batch };
}

function nightmareWeeklyBatchUpdates(teams, sequenceState = null) {
  return (teams || []).map((team) => {
    const teamState = sequenceState?.teams?.[String(team.id)] || null;
    const completed =
      teamState?.status === "completed" && teamState?.success === true;
    return {
      teamId: team.id,
      status: completed ? "completed" : teamState?.status || "failed",
      success: completed,
      error: completed ? null : teamState?.error || null,
    };
  });
}

async function verifyRefreshedGameToken(token, refreshed) {
  if (!expectedRoleIdFromToken(token)) {
    return { checked: false, expectedRoleId: null, actualRoleId: null };
  }
  let tokenData;
  try {
    tokenData = JSON.parse(refreshed.token);
  } catch {
    throw new Error("刷新后的 Token 格式无效，无法校验角色身份");
  }
  tokenData.name = token.name;
  const client = new GameClient(tokenData, token.ws_url);
  try {
    await client.connect(15000);
    const response = await client.sendWithPromise("role_getroleinfo", {}, 8000);
    return verifyTokenRoleIdentity(token, response);
  } finally {
    client.disconnect();
  }
}

async function repairTokenIdentityFromCredential(token) {
  const credential = await dataStore.getTokenRefreshCredential?.(token.id);
  if (!credential?.bin) {
    const error = new Error("服务器没有保存该账号可用于自动修复的 BIN");
    error.code = "MISSING_REFRESH_CREDENTIAL";
    throw error;
  }
  const repaired = await refreshCredentialAndUpdateToken({
    token,
    credential,
    dataStore,
    verifyRefreshedToken: verifyRefreshedGameToken,
  });
  return repaired.updated;
}

// ==================== 任务执行引擎 ====================
const runningTasks = new Set();
const accountReservedWaitingTasks = new Set();
const runningNightmareTeams = new Set();
const NIGHTMARE_STAR_AUTOMATION_CONCURRENCY = 4;
let nightmareStarManualPending = false;
let nightmareLotteryManualPending = false;
const nightmareSequenceGate = new NightmareSequenceGate();
let failedTaskRetryScheduler = null;
const tokenLockQueue = new TokenLockQueue();
const manualLeaseManager = new ManualLeaseManager({
  lockQueue: tokenLockQueue,
});
const lineupRunStore = new LineupRunStore({ dataStore });
const tokenRefreshManager = createTokenRefreshManager({
  dataStore,
  addLog,
  verifyRefreshedToken: verifyRefreshedGameToken,
});
const pushSessionManager = new PushSessionManager({
  dataStore,
  lockQueue: tokenLockQueue,
  tokenRefreshManager,
  createClient: gameClientForToken,
  repairToken: repairTokenIdentityFromCredential,
  log: async ({ level, taskType, tokenId, tokenName, message, runId }) => {
    const safeMessage = sanitizeLogMessage(message);
    addLog(
      level === "error" ? "ERROR" : level === "warning" ? "WARN" : "INFO",
      "pushing",
      safeMessage,
      { tokenId, runId },
    );
    await logToDb(
      null,
      tokenName,
      taskType || "pushingSession",
      level,
      safeMessage,
      { runId, tokenId, source: "nas-pushing", level },
    );
  },
});

const ACCOUNT_RESERVED_AUTO_SOURCES = new Set([
  "nas",
  "nas-cron",
  "nas-scheduler",
  "nas-retry",
  "nas-cross-week-resume",
]);

async function waitForAccountReservedWindow(task, source) {
  if (!ACCOUNT_RESERVED_AUTO_SOURCES.has(source)) return true;
  const reserved = getAccountReservedDelay(new Date());
  if (reserved.delayMs <= 0) return true;
  if (accountReservedWaitingTasks.has(task.id)) {
    addLog(
      "WARN",
      "cron",
      `任务“${task.name}”已在账号保留时段等待中，忽略重复触发`,
      { taskId: task.id },
    );
    return false;
  }

  accountReservedWaitingTasks.add(task.id);
  const resumeText = reserved.resumeAt.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
  const waitMessage = `账号保留时段（${reserved.label}）：任务“${task.name}”将延后到 ${resumeText} 执行`;
  addLog("INFO", "cron", waitMessage, {
    taskId: task.id,
    resumeAt: reserved.resumeAt.toISOString(),
  });
  await logToDb(task.id, null, "accountReservedDeferred", "info", waitMessage, {
    source,
    level: "info",
  });
  try {
    await sleep(reserved.delayMs);
  } finally {
    accountReservedWaitingTasks.delete(task.id);
  }
  addLog("INFO", "cron", `账号保留时段结束，开始补跑任务“${task.name}”`, {
    taskId: task.id,
  });
  return true;
}

async function refreshWeeklyActivityState({
  verifyGame = false,
  source = "manual",
} = {}) {
  let state = await weeklyActivityStateStore.snapshot();
  if (!verifyGame || state.activityPhase !== "active") return state;

  const tokens = await loadTokens();
  const token = tokens[0];
  if (!token) {
    return weeklyActivityStateStore.verificationUnavailable(
      new Error("没有可用于周常校验的启用账号"),
      { tokenName: null },
    );
  }

  const lockTaskId = `weekly-activity-refresh:${source}`;
  if (tokenLockQueue.isLocked(token.id)) {
    return weeklyActivityStateStore.verificationUnavailable(
      new Error("首个启用账号正被其他任务占用"),
      { tokenId: token.id, tokenName: token.name },
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort("等待周常校验账号锁超时");
  }, 8_000);
  let client = null;
  try {
    await tokenLockQueue.acquire(token.id, lockTaskId, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    client = gameClientForToken(token);
    await withTimeout(client.connect(12_000), 15_000, "连接周常校验账号");
    const roleResponse = await withTimeout(
      client.sendWithPromise("role_getroleinfo", {}, 8_000),
      10_000,
      "读取周常校验角色",
    );
    const expectedRoleId = expectedRoleIdFromToken(token);
    if (expectedRoleId) {
      verifyTokenRoleIdentity(token, roleResponse);
    }
    const activityResponse = await withTimeout(
      client.sendWithPromise("activity_get", {}, 8_000),
      10_000,
      "读取游戏周常活动",
    );
    state = await weeklyActivityStateStore.verify(activityResponse, {
      tokenId: token.id,
      tokenName: token.name,
      source: "game",
    });
    addLog(
      state.gameVerification.status === "matched" ? "INFO" : "WARN",
      "weeklyActivity",
      `周常游戏校验（${source}）：${state.gameVerification.message}`,
      { tokenId: token.id },
    );
    return state;
  } catch (error) {
    state = await weeklyActivityStateStore.verificationUnavailable(error, {
      tokenId: token.id,
      tokenName: token.name,
    });
    addLog(
      "WARN",
      "weeklyActivity",
      `周常游戏校验失败（${source}）：${state.gameVerification.message}`,
      { tokenId: token.id },
    );
    return state;
  } finally {
    clearTimeout(timer);
    client?.disconnect();
    tokenLockQueue.release(token.id, lockTaskId);
  }
}

async function executeTask(task, { source = "nas", retryAttempt = 0 } = {}) {
  if (!task?.id) throw new Error("任务缺少 id");
  const taskKeys = parseTaskKeys(task);
  if (shouldSkipMonthEndTask({ taskKeys, source })) {
    const message = `任务“${task.name}”仅在本月最后一天自动执行，今天不是月末，已跳过`;
    addLog("INFO", "task", message, { taskId: task.id });
    await logToDb(task.id, null, "monthEndSkip", "info", message, {
      source,
      level: "info",
    });
    return false;
  }
  if (!(await waitForAccountReservedWindow(task, source))) return false;
  const isNightmareTask = taskKeys.includes("nightmareChallenge");
  if (!isNightmareTask) {
    const gateWait = await nightmareSequenceGate.wait(task.id, {
      onWait: (ownerTaskId) => {
        const waitMessage = `十殿序列 ${ownerTaskId} 正在运行，任务“${task.name}”进入等待队列`;
        addLog("INFO", "task", waitMessage, { taskId: task.id });
        void logToDb(
          task.id,
          null,
          "nightmareSequenceWait",
          "info",
          waitMessage,
          { source, level: "info" },
        );
      },
    });
    if (!gateWait.shouldRun) return false;
  }
  if (runningTasks.has(task.id)) {
    addLog("WARN", "task", `任务正在执行，跳过重复调用: ${task.name}`, {
      taskId: task.id,
    });
    return false;
  }

  runningTasks.add(task.id);
  const runId = randomUUID();
  let nightmareGateLease = null;
  let result = null;
  try {
    if (isNightmareTask) {
      nightmareGateLease = await nightmareSequenceGate.acquire(task.id);
    }
    result = await executeTaskUnlocked(task, runId, { source });
    return true;
  } finally {
    nightmareGateLease?.release();
    runningTasks.delete(task.id);
    const failedTokenIds = result?.failedTokenIds || [];
    const deferredTokenIds = result?.deferredTokenIds || [];
    const retryTokenIds = [
      ...new Set([...failedTokenIds, ...deferredTokenIds]),
    ];
    if (retryAttempt === 0 && retryTokenIds.length > 0) {
      const retry = failedTaskRetryScheduler?.schedule({
        task,
        tokenIds: retryTokenIds,
        source,
        reason: failedTokenIds.length > 0 ? "retry" : "deferred",
        delayMs:
          failedTokenIds.length > 0
            ? undefined
            : DEFERRED_LEGACY_FOLLOWUP_DELAY_MS,
      });
      if (retry) {
        const retryMessage =
          failedTokenIds.length > 0
            ? `${retry.tokenIds.length} 个失败账号将在`
            : `${retry.tokenIds.length} 个账号已开始收集，将在`;
        void logToDb(
          task.id,
          null,
          "taskRetryScheduled",
          "info",
          `${task.name}: ${retryMessage} ${new Date(retry.scheduledAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })} 自动${failedTokenIds.length > 0 ? "重试一次" : "领取"}`,
          { source: "nas-retry", level: "info" },
        ).catch((error) =>
          addLog("ERROR", "taskRetry", `记录重试计划失败: ${error.message}`, {
            taskId: task.id,
          }),
        );
      }
    }
  }
}

async function executeTaskUnlocked(task, runId, { source = "nas" } = {}) {
  task = applyBatchSettingsToTask(task, await dataStore.getBatchSettings());
  const addTaskRunLog = async (
    message,
    {
      type = "info",
      taskType = null,
      token = null,
      runId = null,
      source = "nas",
    } = {},
  ) => {
    const safeMessage = sanitizeLogMessage(message);
    addLog(
      type === "error" ? "ERROR" : type === "warning" ? "WARN" : "INFO",
      "task",
      safeMessage,
      { taskId: task.id, tokenId: token?.id || null, source },
    );
    await logToDb(
      task.id,
      token?.name || null,
      taskType,
      type === "warning" ? "warn" : type,
      safeMessage,
      { runId, tokenId: token?.id || null, source, level: type },
    );
  };

  // 兼容旧字段 token_ids 和新字段 selected_tokens
  let tokenIds = task.selected_tokens || task.token_ids;
  if (typeof tokenIds === "string") {
    try {
      tokenIds = JSON.parse(tokenIds);
    } catch {
      tokenIds = [];
    }
  }
  const parsedTaskKeys = parseTaskKeys(task);
  const isPureWeirdTowerTask =
    parsedTaskKeys.length > 0 &&
    parsedTaskKeys.every((key) => WEIRD_TOWER_TASK_PHASES[key]);
  let taskStartedLogged = false;
  const addTaskStartedLog = async () => {
    if (taskStartedLogged) return;
    taskStartedLogged = true;
    await addTaskRunLog(`=== 开始执行定时任务: ${task.name} ===`, {
      taskType: "taskStarted",
      runId,
      source,
    });
  };
  if (!isPureWeirdTowerTask) await addTaskStartedLog();

  const isNightmareChallenge = parsedTaskKeys.includes("nightmareChallenge");
  const isNightmareStarChallenge = parsedTaskKeys.includes(
    "nightmareStarChallenge",
  );
  const isNightmareLotteryManual =
    parsedTaskKeys.length === 1 &&
    parsedTaskKeys[0] === "nightmareAutoLottery" &&
    Boolean(task.options?.nightmareLotteryManual);
  if (
    !isNightmareChallenge &&
    !isNightmareStarChallenge &&
    (!Array.isArray(tokenIds) || tokenIds.length === 0)
  ) {
    await addTaskRunLog("没有选中的token，跳过", {
      type: "warning",
      runId,
      source,
    });
    return;
  }

  if (isNightmareStarChallenge) {
    if (parsedTaskKeys.length !== 1) {
      await addTaskRunLog(
        "十殿星级挑战必须单独放在一个定时任务中，不能与其他任务类型混用",
        { type: "error", runId, source },
      );
      return;
    }
    const settings = normalizeNightmareSettings(task.options?.nightmare);
    const manualSelection = Boolean(task.options?.nightmareStarManual);
    tokenIds = manualSelection
      ? [
          ...new Set((Array.isArray(tokenIds) ? tokenIds : []).map(String)),
        ].filter(Boolean)
      : getNightmareStarAccountIds(settings.teams);
    if (tokenIds.length === 0) {
      await addTaskRunLog(
        manualSelection
          ? "十殿星级挑战没有选中的可执行账号"
          : "十殿星级挑战没有可执行的启用队伍账号",
        {
          type: "error",
          taskType: "nightmareStarChallenge",
          runId,
          source,
        },
      );
      return;
    }
    await addTaskRunLog(
      manualSelection
        ? `十殿星级挑战将处理手动选中的 ${tokenIds.length} 个账号`
        : `十殿星级挑战将处理启用十殿队伍成员并集，共 ${tokenIds.length} 个账号`,
      {
        type: "info",
        taskType: "nightmareStarChallenge",
        runId,
        source,
      },
    );
  }

  let nightmareExecution = null;
  if (isNightmareChallenge) {
    if (parsedTaskKeys.length !== 1) {
      await addTaskRunLog(
        "自动十殿必须单独放在一个定时任务中，不能与其他任务类型混用",
        { type: "error", runId, source },
      );
      return;
    }
    const settings = normalizeNightmareSettings(task.options?.nightmare);
    const singleTeam =
      source === "nas-manual" && Boolean(task.options?.nightmareSingleTeam);
    let teams;
    if (singleTeam) {
      const selectedTeam = getNightmareTeam(
        settings,
        task.options?.nightmareTeamId,
      );
      if (!selectedTeam) {
        await addTaskRunLog("没有找到可立即执行的十殿队伍配置", {
          type: "error",
          taskType: "nightmare",
          runId,
          source,
        });
        return;
      }
      teams = [
        {
          ...selectedTeam,
          crossWeek: false,
          forceCrossWeek: false,
          fastMode:
            Boolean(task.options?.nightmareForceFastMode) ||
            Boolean(selectedTeam.fastMode),
        },
      ];
    } else {
      teams = settings.teams
        .filter((team) => team.enabled)
        .map((team) => ({
          ...team,
          forceCrossWeek: false,
          fastMode:
            Boolean(task.options?.nightmareForceFastMode) ||
            Boolean(team.fastMode),
        }));
    }
    if (teams.length === 0) {
      await addTaskRunLog("十殿序列没有启用中的队伍", {
        type: "error",
        taskType: "nightmare",
        runId,
        source,
      });
      return;
    }
    for (const team of teams) {
      const teamValidation = validateNightmareTeam(team);
      if (!teamValidation.valid) {
        await addTaskRunLog(
          `十殿队伍“${team.name || team.id}”配置无效：${teamValidation.errors.join("；")}`,
          { type: "error", taskType: "nightmare", runId, source },
        );
        return;
      }
      Object.assign(team, teamValidation.team);
    }
    if (!singleTeam && ["nas-cron", "nas-scheduler"].includes(source)) {
      const existingState =
        (await dataStore.getNightmareRunState?.(task.id)) || null;
      const resumable =
        existingState?.mode === "sequence" &&
        !["completed", "stopped", "stopped-after-cleanup"].includes(
          existingState.phase,
        );
      if (!resumable && !isNightmareSequenceStartWindow()) {
        await addTaskRunLog("自动十殿序列只允许在周日 23:50 启动，本次未执行", {
          type: "error",
          taskType: "nightmare",
          runId,
          source,
        });
        return;
      }
    }
    nightmareExecution = {
      kind: singleTeam ? "single" : "sequence",
      teams,
      weeklyTeams: settings.teams.filter((team) => team.enabled),
      lottery: settings.lottery,
      starChallenge: settings.starChallenge,
    };
    tokenIds = [
      ...new Set(
        teams.flatMap((team) => getNightmareTeamAccountIds(team).map(String)),
      ),
    ];
    await addTaskRunLog(
      singleTeam
        ? `手动十殿立即执行队伍“${teams[0].name}”，忽略跨周设置`
        : `自动十殿序列将执行 ${teams.length} 支启用队伍，使用配置账号 ${tokenIds.length} 个，忽略任务中的手选账号`,
      { type: "info", taskType: "nightmare", runId, source },
    );
  }

  // 支持多任务：selected_tasks 是数组，每个元素是 TASK_DEFINITIONS 的 key
  const taskKeys = parsedTaskKeys;
  if (!Array.isArray(taskKeys) || taskKeys.length === 0) {
    await addTaskRunLog("没有选择任何任务类型", {
      type: "error",
      runId,
      source,
    });
    return;
  }

  let taskDefinitions = [];
  for (const key of taskKeys) {
    const taskDef = TASK_DEFINITIONS[key];
    if (!taskDef) {
      await addTaskRunLog(`未知任务类型: ${key}，跳过`, {
        type: "warning",
        taskType: key,
        runId,
        source,
      });
      continue;
    }
    taskDefinitions.push({ key, taskDef });
  }
  const retiredTasks = taskDefinitions.filter(
    ({ taskDef }) => taskDef.retired === true,
  );
  if (retiredTasks.length > 0) {
    await addTaskRunLog(
      `已跳过往期下线任务：${retiredTasks.map(({ taskDef }) => taskDef.name).join("、")}`,
      { type: "warning", taskType: "retiredTasks", runId, source },
    );
    taskDefinitions = taskDefinitions.filter(
      ({ taskDef }) => taskDef.retired !== true,
    );
  }
  if (taskDefinitions.length === 0) {
    if (retiredTasks.length > 0) {
      return {
        hadErrors: false,
        failedTokenIds: [],
        deferredTokenIds: [],
        skippedReason: "retired_tasks",
      };
    }
    await addTaskRunLog("没有有效的命令可执行", {
      type: "error",
      runId,
      source,
    });
    return;
  }

  let weeklyActivityState = null;
  try {
    weeklyActivityState = await weeklyActivityStateStore.snapshot();
  } catch (error) {
    await addTaskRunLog(
      `读取服务器周常状态失败，怪异塔任务将安全跳过：${error.message}`,
      { type: "warning", taskType: "weeklyActivity", runId, source },
    );
  }
  const requestedTaskKeys = taskDefinitions.map(({ key }) => key);
  const weeklyGate = splitWeeklyTaskKeys(
    requestedTaskKeys,
    weeklyActivityState || {},
  );
  if (weeklyGate.skipped.length > 0) {
    const shouldLogWeeklyGateSkip =
      await weeklyActivityStateStore.claimWeeklyGateSkipLog(
        task.id,
        weeklyGate.skipped,
      );
    const allowedKeys = new Set(weeklyGate.allowed);
    taskDefinitions = taskDefinitions.filter(({ key }) => allowedKeys.has(key));
    if (shouldLogWeeklyGateSkip) {
      const reasonText = weeklyGate.skipped
        .map(({ key, reason }) => `${reason}（${key}）`)
        .join("；");
      await addTaskRunLog(
        taskDefinitions.length === 0
          ? `${reasonText}；已在获取账号锁和连接前跳过`
          : reasonText,
        {
          type: "info",
          taskType: "weeklyActivityGate",
          runId,
          source,
        },
      );
    }
  }
  if (taskDefinitions.length === 0) {
    return {
      hadErrors: false,
      failedTokenIds: [],
      deferredTokenIds: [],
      skippedReason: "weekly_activity_closed",
    };
  }
  await addTaskStartedLog();

  const allTokens = await loadTokens();
  const targetTokens = allTokens.filter((t) => tokenIds.includes(t.id));
  if (targetTokens.length === 0) {
    await addTaskRunLog("没有找到匹配的tokens", {
      type: "warning",
      runId,
      source,
    });
    return;
  }
  if (nightmareExecution) {
    nightmareExecution.arenaFormations = getArenaFormationMap(targetTokens);
  }

  await addTaskRunLog(`=== 将执行于 ${targetTokens.length} 个角色 ===`, {
    taskType: "taskStarted",
    runId,
    source,
  });

  const duplicateRoleGroups = findDuplicateExpectedRoles(targetTokens);
  const blockedByDuplicate = new Set(
    duplicateRoleGroups.flatMap(({ tokens: duplicates }) =>
      duplicates.map((token) => token.id),
    ),
  );
  if (duplicateRoleGroups.length > 0) {
    await addTaskRunLog(
      duplicateRoleGroups
        .map(
          ({ roleId, tokens: duplicates }) =>
            `检测到重复角色 ${roleId}：${duplicates.map((token) => token.name).join("、")}`,
        )
        .join("；"),
      {
        type: "error",
        taskType: "roleIdentity",
        runId,
        source,
      },
    );
  }

  let taskHadErrors = false;
  const failedTokenIds = [];
  const deferredTokenIds = [];
  const seenActualRoles = new Map();
  let queued = false;
  const taskLease = await tokenLockQueue.acquireAll(
    targetTokens.map((token) => token.id),
    task.id,
    {
      onWait: (holderTaskId) => {
        if (queued) return;
        queued = true;
        void addTaskRunLog(
          `任务“${task.name}”已进入队列，等待前序任务结束 (${holderTaskId})`,
          { taskType: "taskQueue", runId, source },
        );
      },
    },
  );
  if (queued) {
    await addTaskRunLog(`任务“${task.name}”排队结束，开始执行`, {
      taskType: "taskQueue",
      runId,
      source,
    });
  }

  const refreshSummary = await tokenRefreshManager.run({
    tokenIds: targetTokens.map((token) => token.id),
  });
  if (
    refreshSummary.refreshed ||
    refreshSummary.failed ||
    refreshSummary.missingCredentials
  ) {
    await addTaskRunLog(
      `Token 预检查：自动刷新 ${refreshSummary.refreshed}，缺少 BIN 凭据 ${refreshSummary.missingCredentials}，失败 ${refreshSummary.failed}`,
      {
        type: refreshSummary.failed ? "warning" : "info",
        taskType: "tokenRefresh",
        runId,
        source,
      },
    );
  }

  if (isNightmareLotteryManual) {
    try {
      const manualTokens = targetTokens.filter(
        (token) => !blockedByDuplicate.has(token.id),
      );
      const lottery = await runNightmareLotteryAfterChallenge({
        teams: [],
        tokenIds: manualTokens.map((token) => token.id),
        lotterySettings: {
          ...(task.options?.nightmare?.lottery || {}),
          enabled: true,
        },
        addTaskRunLog,
        runId,
        source,
        startMessage: `手动十殿抽奖开始，将为 ${manualTokens.length} 个选中账号领取本周铃铛并清空免费寻宝次数`,
      });
      const failedIds = new Set(
        lottery.accounts
          .filter((account) => !account.success)
          .map((account) => String(account.tokenId)),
      );
      for (const token of targetTokens) {
        if (blockedByDuplicate.has(token.id)) failedIds.add(String(token.id));
      }
      const hadErrors = lottery.hadErrors || failedIds.size > 0;
      await dataStore.markTaskRun(task.id);
      return {
        hadErrors,
        failedTokenIds: [...failedIds],
        deferredTokenIds: [],
      };
    } catch (error) {
      await addTaskRunLog(`手动十殿抽奖失败：${error.message}`, {
        type: "error",
        taskType: "nightmareAutoLottery",
        runId,
        source,
      });
      await dataStore.markTaskRun(task.id);
      return {
        hadErrors: true,
        failedTokenIds: targetTokens.map((token) => String(token.id)),
        deferredTokenIds: [],
      };
    } finally {
      taskLease.release();
    }
  }

  const runTokenAttempt = async (
    token,
    { allowAutomaticRepair = true } = {},
  ) => {
    if (blockedByDuplicate.has(token.id)) {
      await addTaskRunLog(
        `${token.name}: 该账号与其他 Token 绑定到同一预期角色，已阻止执行`,
        {
          type: "error",
          taskType: "roleIdentity",
          token,
          runId,
          source,
        },
      );
      return { hadErrors: true, deferred: false };
    }
    let tokenData;
    try {
      tokenData =
        typeof token.token === "string" && token.token.startsWith("{")
          ? JSON.parse(token.token)
          : {
              roleToken: token.token,
              roleId: token.roleId,
              sessId: token.sessId,
              connId: token.connId,
              isRestore: token.isRestore,
            };
    } catch (err) {
      await addTaskRunLog(`Token解析失败: ${token.name} (${err.message})`, {
        type: "error",
        taskType: "token",
        token,
        runId,
        source,
      });
      return { hadErrors: true };
    }

    tokenData.name = token.name;
    const client = new GameClient(tokenData, token.ws_url);
    let hadErrors = false;
    let deferred = false;
    await addTaskRunLog(`=== 开始执行: ${token.name} ===`, {
      taskType: taskKeys.join(","),
      token,
      runId,
      source,
    });

    const repairAndRetry = async (reason) => {
      if (!allowAutomaticRepair) return null;
      await addTaskRunLog(
        `${token.name}: ${reason}，正在使用服务器 BIN 重新登录并重连`,
        {
          type: "warning",
          taskType: "tokenRefresh",
          token,
          runId,
          source,
        },
      );
      client.disconnect();
      try {
        const repairedToken = await repairTokenIdentityFromCredential(token);
        await addTaskRunLog(
          `${token.name}: 服务器 BIN 重新登录成功，已原地更新 Token 并重试任务`,
          {
            type: "success",
            taskType: "tokenRefresh",
            token: repairedToken,
            runId,
            source,
          },
        );
        return await runTokenAttempt(repairedToken, {
          allowAutomaticRepair: false,
        });
      } catch (repairError) {
        await addTaskRunLog(
          `${token.name}: 服务器 BIN 自动恢复失败：${repairError.message}`,
          {
            type: "error",
            taskType: "tokenRefresh",
            token,
            runId,
            source,
          },
        );
        return { hadErrors: true, deferred: false };
      }
    };

    try {
      try {
        await client.connect(15000);
      } catch (connectError) {
        const repaired = await repairAndRetry(
          `首次连接失败：${connectError.message}`,
        );
        if (repaired) return repaired;
        hadErrors = true;
        await addTaskRunLog(
          `${token.name}: 连接失败且无法使用服务器 BIN 自动恢复 (${connectError.message})`,
          {
            type: "error",
            taskType: taskKeys.join(","),
            token,
            runId,
            source,
          },
        );
        return { hadErrors: true, deferred: false };
      }
      const expectedRoleId = expectedRoleIdFromToken(token);
      let roleResponse = null;
      try {
        roleResponse = await client.sendWithPromise(
          "role_getroleinfo",
          {},
          8000,
        );
      } catch (e) {
        const repaired = await repairAndRetry(`获取角色信息失败：${e.message}`);
        if (repaired) return repaired;
        if (expectedRoleId) {
          hadErrors = true;
          await addTaskRunLog(
            `${token.name}: 获取角色信息失败，无法确认账号身份，已阻止执行 (${e.message})`,
            {
              type: "error",
              taskType: "roleIdentity",
              token,
              runId,
              source,
            },
          );
          return { hadErrors: true, deferred: false };
        }
        hadErrors = true;
        await addTaskRunLog(`${token.name}: 获取角色信息失败 (${e.message})`, {
          type: "warning",
          taskType: "role_getroleinfo",
          token,
          runId,
          source,
        });
      }

      if (roleResponse) {
        let identity;
        try {
          identity = verifyTokenRoleIdentity(token, roleResponse);
        } catch (error) {
          if (error.roleIdentityMismatch && allowAutomaticRepair) {
            await addTaskRunLog(
              `${token.name}: 检测到角色身份异常，正在使用服务器 BIN 自动修复`,
              {
                type: "warning",
                taskType: "roleIdentity",
                token,
                runId,
                source,
              },
            );
            client.disconnect();
            try {
              const repairedToken =
                await repairTokenIdentityFromCredential(token);
              await addTaskRunLog(
                `${token.name}: 自动修复成功，角色已校正为 ${error.expectedRoleId}，继续执行任务`,
                {
                  type: "success",
                  taskType: "roleIdentity",
                  token: repairedToken,
                  runId,
                  source,
                },
              );
              return await runTokenAttempt(repairedToken, {
                allowAutomaticRepair: false,
              });
            } catch (repairError) {
              hadErrors = true;
              const repairMessage = `自动修复失败：${repairError.message}`;
              await dataStore
                .updateToken?.(token.id, {
                  expected_role_id:
                    expectedRoleIdFromToken(token) ??
                    token.expected_role_id ??
                    null,
                  last_verified_role_id: null,
                  role_identity_verified_at: null,
                  role_identity_error: repairMessage,
                })
                .catch(() => {});
              await addTaskRunLog(
                `${token.name}: ${error.message}；${repairMessage}`,
                {
                  type: "error",
                  taskType: "roleIdentity",
                  token,
                  runId,
                  source,
                },
              );
              return { hadErrors: true, deferred: false };
            }
          }
          hadErrors = true;
          await dataStore
            .updateToken?.(token.id, {
              expected_role_id:
                expectedRoleIdFromToken(token) ??
                token.expected_role_id ??
                null,
              last_verified_role_id: null,
              role_identity_verified_at: null,
              role_identity_error: error.message,
            })
            .catch(() => {});
          await addTaskRunLog(`${token.name}: ${error.message}，已阻止执行`, {
            type: "error",
            taskType: "roleIdentity",
            token,
            runId,
            source,
          });
          return { hadErrors: true, deferred: false };
        }
        if (identity.checked) {
          const previousToken = seenActualRoles.get(identity.actualRoleId);
          if (previousToken) {
            hadErrors = true;
            const duplicateMessage = `实际登录角色 ${identity.actualRoleId} 与 ${previousToken.name} 重复`;
            await dataStore
              .updateToken?.(token.id, {
                expected_role_id: identity.expectedRoleId,
                last_verified_role_id: identity.actualRoleId,
                role_identity_verified_at: new Date().toISOString(),
                role_identity_error: duplicateMessage,
              })
              .catch(() => {});
            await addTaskRunLog(
              `${token.name}: ${duplicateMessage}，已阻止执行`,
              {
                type: "error",
                taskType: "roleIdentity",
                token,
                runId,
                source,
              },
            );
            return { hadErrors: true, deferred: false };
          }
          seenActualRoles.set(identity.actualRoleId, token);
          await dataStore
            .updateToken?.(token.id, {
              expected_role_id: identity.expectedRoleId,
              last_verified_role_id: identity.actualRoleId,
              role_identity_verified_at: new Date().toISOString(),
              role_identity_error: null,
            })
            .catch(() => {});
          await addTaskRunLog(
            `${token.name}: 角色身份校验通过（${identity.actualRoleId}）`,
            {
              type: "success",
              taskType: "roleIdentity",
              token,
              runId,
              source,
            },
          );
        }
      }

      const weirdTowerTaskKeys = new Set(
        taskDefinitions
          .map(({ key }) => key)
          .filter((key) => WEIRD_TOWER_TASK_PHASES[key]),
      );
      const blockedWeirdTowerKeys = new Set();
      if (weirdTowerTaskKeys.size > 0) {
        try {
          const activityResponse = await withTimeout(
            client.sendWithPromise("activity_get", {}, 8_000),
            10_000,
            "校验游戏周常活动",
          );
          weeklyActivityState = await weeklyActivityStateStore.verify(
            activityResponse,
            {
              tokenId: token.id,
              tokenName: token.name,
              source: "game",
            },
          );
          if (weeklyActivityState.gameVerification.status === "mismatch") {
            for (const key of weirdTowerTaskKeys) {
              blockedWeirdTowerKeys.add(key);
            }
            await addTaskRunLog(
              `${token.name}: ${weeklyActivityState.gameVerification.message}，已停止怪异塔写操作`,
              {
                type: "warning",
                taskType: "weeklyActivityVerification",
                token,
                runId,
                source,
              },
            );
          }
        } catch (error) {
          for (const key of weirdTowerTaskKeys) {
            blockedWeirdTowerKeys.add(key);
          }
          if (taskDefinitions.length === weirdTowerTaskKeys.size) {
            hadErrors = true;
          }
          await addTaskRunLog(
            `${token.name}: 无法通过 activity_get 校验周常状态，已停止怪异塔写操作：${error.message}`,
            {
              type: "error",
              taskType: "weeklyActivityVerification",
              token,
              runId,
              source,
            },
          );
        }
      }
      await sleep(500);

      for (const { key, taskDef } of taskDefinitions) {
        try {
          if (weirdTowerTaskKeys.has(key)) {
            if (blockedWeirdTowerKeys.has(key)) continue;
            weeklyActivityState = await weeklyActivityStateStore.snapshot();
            const dynamicGate = splitWeeklyTaskKeys([key], weeklyActivityState);
            if (dynamicGate.skipped.length > 0) {
              await addTaskRunLog(
                `${token.name}: ${dynamicGate.skipped[0].reason}`,
                {
                  type: "info",
                  taskType: "weeklyActivityGate",
                  token,
                  runId,
                  source,
                },
              );
              continue;
            }
          }
          const cmdResults = taskDef.run
            ? await taskDef.run(client, {
                token,
                task,
                weeklyActivityState,
                studyRetryStore: studyRetryStateStore,
                studyReviewStore: studyQuestionReviewStore,
                source,
                log: (message, type = "info") => {
                  void addTaskRunLog(`${token.name}: ${message}`, {
                    type,
                    taskType: key,
                    token,
                    runId,
                    source,
                  });
                },
              })
            : await client.executeBatch(taskDef.commands, 800);

          for (const result of cmdResults) {
            const type = !result.success
              ? "error"
              : result.status === "warning"
                ? "warning"
                : result.status === "info"
                  ? "info"
                  : "success";
            if (!result.success) hadErrors = true;
            if (result.deferred) deferred = true;
            const detail =
              result.message ||
              result.error ||
              (result.success ? "执行成功" : "执行失败");
            await addTaskRunLog(`${token.name}: ${detail}`, {
              type,
              taskType: result.cmd,
              token,
              runId,
              source,
            });
          }
        } catch (error) {
          hadErrors = true;
          await addTaskRunLog(`${token.name}: ${error.message}`, {
            type: "error",
            taskType: key,
            token,
            runId,
            source,
          });
          if (!client.connected) break;
        }
      }
    } catch (error) {
      hadErrors = true;
      await addTaskRunLog(`${token.name}: ${error.message}`, {
        type: "error",
        taskType: taskKeys.join(","),
        token,
        runId,
        source,
      });
    } finally {
      client.disconnect();
    }

    await addTaskRunLog(`=== ${token.name} 连接清理结束 ===`, {
      type: "info",
      taskType: taskKeys.join(","),
      token,
      runId,
      source,
    });
    return { hadErrors, deferred };
  };

  if (nightmareExecution) {
    const teamIds = nightmareExecution.teams.map((team) => String(team.id));
    const weeklyTeams =
      nightmareExecution.weeklyTeams?.length > 0
        ? nightmareExecution.weeklyTeams
        : nightmareExecution.teams;
    const runningTeamId = teamIds.find((teamId) =>
      runningNightmareTeams.has(teamId),
    );
    if (runningTeamId) {
      await addTaskRunLog(`十殿队伍 ${runningTeamId} 正在运行，跳过重复调用`, {
        type: "warning",
        taskType: "nightmare",
        runId,
        source,
      });
      taskLease.release();
      return { hadErrors: false, failedTokenIds: [], deferredTokenIds: [] };
    }
    teamIds.forEach((teamId) => runningNightmareTeams.add(teamId));
    let clients = new Map();
    try {
      await setNightmareWeeklyBatchTeams(
        weeklyTeams,
        nightmareExecution.kind === "sequence"
          ? weeklyTeams.map((team) => ({
              teamId: team.id,
              status: "running",
              success: null,
            }))
          : [
              {
                teamId: nightmareExecution.teams[0].id,
                status: "running",
                success: null,
              },
            ],
      );
      if (nightmareExecution.kind === "sequence") {
        const result = await runNightmareSequence({
          task,
          teams: nightmareExecution.teams,
          arenaFormations: nightmareExecution.arenaFormations,
          addTaskRunLog,
          runId,
          source,
          onTeamCompleted: (team) =>
            runNightmareTeamLotteryEarly({
              team,
              weeklyTeams,
              lotterySettings: nightmareExecution.lottery,
              addTaskRunLog,
              runId,
              source,
            }),
        });
        await setNightmareWeeklyBatchTeams(
          weeklyTeams,
          nightmareWeeklyBatchUpdates(weeklyTeams, result.state),
        );
        const starChallenge = await maybeRunNightmareStarWeeklyChallenge({
          teams: weeklyTeams,
          starChallengeSettings: nightmareExecution.starChallenge,
          addTaskRunLog,
          runId,
          source,
        });
        const lottery = await maybeRunNightmareWeeklyLottery({
          teams: weeklyTeams,
          lotterySettings: nightmareExecution.lottery,
          addTaskRunLog,
          runId,
          source,
        });
        await dataStore.markTaskRun(task.id);
        return {
          hadErrors:
            !result.success || starChallenge.hadErrors || lottery.hadErrors,
          failedTokenIds: [],
          deferredTokenIds: [],
        };
      }

      const nightmareTeam = nightmareExecution.teams[0];
      const savedState =
        (await dataStore.getNightmareRunState?.(task.id)) || null;
      const resumeCrossWeek = savedState?.phase === "paused-cross-week";
      const connectCurrentTeam = async ({ leaderOnly = false } = {}) => {
        const connected = await connectNightmareTeamForSequence(nightmareTeam, {
          addTaskRunLog,
          runId,
          source,
          leaderOnly,
        });
        clients = connected.clients;
        return connected;
      };
      const connected = await connectCurrentTeam({
        leaderOnly: resumeCrossWeek,
      });
      const runner = new NightmareRunner({
        clients,
        tokens: connected.tokensById,
        arenaFormations: nightmareExecution.arenaFormations,
        log: (message, type = "info") => {
          void addTaskRunLog(message, {
            type,
            taskType: "nightmare",
            runId,
            source,
          });
        },
      });
      const initialState =
        savedState && savedState.phase !== "completed"
          ? savedState
          : { taskId: task.id, teamId: nightmareTeam.id };
      const result = await runner.runChallenge(nightmareTeam, {
        state: initialState,
        saveState: async (state) => {
          const saved = await dataStore.saveNightmareRunState?.({
            ...state,
            taskId: task.id,
            teamId: nightmareTeam.id,
          });
          return saved;
        },
        onPause: async (state) => {
          disconnectNightmareClients(clients);
          clients = new Map();
          await addTaskRunLog(
            `手动十殿暂停：${nightmareTeam.name} 的 ${state.resumeAt} 状态已保存`,
            {
              type: "info",
              taskType: "nightmareCrossWeek",
              runId,
              source,
            },
          );
        },
        onResume: async () => {
          const resumed = await connectCurrentTeam({ leaderOnly: true });
          clients = resumed.clients;
          return resumed.clients;
        },
        preparationMaxAttempts: NIGHTMARE_PREPARATION_ATTEMPTS,
      });
      const completedState = {
        taskId: task.id,
        teamId: nightmareTeam.id,
        phase: "completed",
        success: result.success,
        attempts: result.attempts,
        roomId: result.roomId || null,
        updatedAt: new Date().toISOString(),
      };
      await dataStore.saveNightmareRunState?.(completedState);
      const nightmareLabel = source === "nas-manual" ? "手动十殿" : "自动十殿";
      await addTaskRunLog(
        result.success
          ? `=== ${nightmareLabel}完成：第 ${result.attempts} 次挑战通关 1-8 层 ===`
          : `=== ${nightmareLabel}结束：${nightmareTeam.maxAttempts} 次挑战均失败 ===`,
        {
          type: result.success ? "success" : "error",
          taskType: "taskCompleted",
          runId,
          source,
        },
      );
      await setNightmareWeeklyBatchTeams(weeklyTeams, [
        {
          teamId: nightmareTeam.id,
          status: result.success ? "completed" : "failed",
          success: Boolean(result.success),
          error: result.success ? null : "挑战次数已用完",
        },
      ]);
      if (result.success) {
        try {
          await runNightmareTeamLotteryEarly({
            team: nightmareTeam,
            weeklyTeams,
            lotterySettings: nightmareExecution.lottery,
            addTaskRunLog,
            runId,
            source,
          });
        } catch (error) {
          await addTaskRunLog(
            `十殿队伍“${nightmareTeam.name}”完成后的即时寻宝异常，后续统一补抽会继续处理：${error.message}`,
            {
              type: "warning",
              taskType: "nightmareAutoLottery",
              runId,
              source,
            },
          );
        }
      }
      const lottery = await maybeRunNightmareWeeklyLottery({
        teams: weeklyTeams,
        lotterySettings: nightmareExecution.lottery,
        addTaskRunLog,
        runId,
        source,
      });
      await dataStore.markTaskRun(task.id);
      return {
        hadErrors: !result.success || lottery.hadErrors,
        failedTokenIds: [],
        deferredTokenIds: [],
      };
    } catch (error) {
      const statePromise = dataStore.getNightmareRunState?.(task.id);
      const latestState = statePromise
        ? await statePromise.catch(() => null)
        : null;
      const persistBlockedCleanup =
        latestState?.phase === "blocked-cleanup" ||
        isNightmareCleanupUncertain(error);
      if (persistBlockedCleanup && latestState?.phase !== "blocked-cleanup") {
        await dataStore.saveNightmareRunState?.({
          taskId: task.id,
          teamId: nightmareExecution.teams[0]?.id || null,
          mode: nightmareExecution.kind,
          phase: "blocked-cleanup",
          reason: error.message,
          updatedAt: new Date().toISOString(),
        });
      }
      if (nightmareExecution.kind === "sequence") {
        await setNightmareWeeklyBatchTeams(
          weeklyTeams,
          nightmareWeeklyBatchUpdates(weeklyTeams, latestState).map((update) =>
            update.status === "running"
              ? { ...update, status: "failed", success: false }
              : update,
          ),
        );
      } else {
        await setNightmareWeeklyBatchTeams(weeklyTeams, [
          {
            teamId: nightmareExecution.teams[0].id,
            status: "failed",
            success: false,
            error: error.message,
          },
        ]);
      }
      await addTaskRunLog(`十殿执行失败：${error.message}`, {
        type: "error",
        taskType: "nightmare",
        runId,
        source,
      });
      await dataStore.markTaskRun(task.id);
      await addTaskRunLog(`=== 定时任务执行完成: ${task.name} ===`, {
        type: "error",
        taskType: "taskCompleted",
        runId,
        source,
      });
      return {
        hadErrors: true,
        failedTokenIds: [],
        deferredTokenIds: [],
      };
    } finally {
      disconnectNightmareClients(clients);
      teamIds.forEach((teamId) => runningNightmareTeams.delete(teamId));
      taskLease.release();
    }
  }

  try {
    const tokenResults =
      taskKeys.length === 1 && taskKeys[0] === "nightmareCharmPurchase"
        ? await Promise.all(targetTokens.map((token) => runTokenAttempt(token)))
        : null;
    if (tokenResults) {
      targetTokens.forEach((token, index) => {
        const result = tokenResults[index];
        if (result.hadErrors) {
          taskHadErrors = true;
          failedTokenIds.push(token.id);
        }
        if (result.deferred) deferredTokenIds.push(token.id);
      });
    } else {
      for (const token of targetTokens) {
        const result = await runTokenAttempt(token);
        if (result.hadErrors) {
          taskHadErrors = true;
          failedTokenIds.push(token.id);
        }
        if (result.deferred) deferredTokenIds.push(token.id);
        await sleep(2000);
      }
    }

    await dataStore.markTaskRun(task.id);
    await addTaskRunLog(`=== 定时任务执行完成: ${task.name} ===`, {
      type: taskHadErrors ? "error" : "success",
      taskType: "taskCompleted",
      runId,
      source,
    });
    return { hadErrors: taskHadErrors, failedTokenIds, deferredTokenIds };
  } finally {
    taskLease.release();
  }
}

failedTaskRetryScheduler = createFailedTaskRetryScheduler({
  dataStore,
  executeTask,
  addLog,
});

async function logToDb(
  taskId,
  tokenName,
  taskType,
  status,
  message,
  { runId = null, tokenId = null, source = "nas", level = null } = {},
) {
  try {
    await dataStore.appendTaskLog({
      run_id: runId,
      task_id: taskId,
      token_id: tokenId,
      token_name: tokenName,
      task_type: taskType,
      status: status || "info",
      level: level || status || "info",
      source,
      message: sanitizeLogMessage(message || ""),
    });
  } catch (e) {
    console.error("写入日志失败:", e.message);
  }
}

async function writeManualNightmareLog({
  taskId,
  runId,
  teamId,
  message,
  type = "info",
  token = null,
  taskType = "nightmare",
}) {
  const level =
    type === "error" ? "ERROR" : type === "warning" ? "WARNING" : "INFO";
  addLog(level, "nightmare", message, { teamId });
  await logToDb(taskId, token?.name || null, taskType, type, message, {
    runId,
    tokenId: token?.id || null,
    source: "nas-manual",
    level: type,
  });
}

// ==================== 定时任务调度 ====================
const cronJobs = new Map();
const maintenanceWaitingTasks = new Set();

async function registerAllCrons() {
  for (const job of cronJobs.values()) job.stop();
  cronJobs.clear();

  let tasks = [];
  try {
    tasks = await dataStore.listTasks({ enabledOnly: true });
    tasks = [...tasks].sort(
      (left, right) =>
        (Number(right.priority) || 0) - (Number(left.priority) || 0),
    );
  } catch (error) {
    addLog("ERROR", "cron", "读取定时任务失败", { error: error.message });
    return;
  }

  for (const task of tasks) {
    registerCron(task);
  }
  addLog("INFO", "cron", `已注册 ${tasks.length} 个定时任务`);
}

async function schedulePausedNightmareResumes() {
  const runs = await dataStore.listNightmareRunStates?.();
  if (!runs) return;
  for (const state of Object.values(runs)) {
    if (!state?.taskId) continue;
    const isSequence = state.mode === "sequence";
    const blocked =
      state.phase === "blocked-cleanup" || state.phase === "blocked";
    const resumable =
      state.phase === "paused-cross-week" ||
      (isSequence && state.phase === "running");
    if (blocked) {
      const task = await dataStore.getTask(state.taskId).catch(() => null);
      addLog(
        "WARN",
        "cron",
        `十殿任务“${task?.name || state.taskId}”保存了未清理状态；为保障无人值守调度，该状态不再占用全局闸门`,
        { taskId: state.taskId },
      );
      continue;
    }
    if (!resumable) continue;
    const task = await dataStore.getTask(state.taskId).catch(() => null);
    if (!task) continue;
    try {
      nightmareSequenceGate.restore(task.id);
    } catch (error) {
      addLog("ERROR", "cron", `恢复十殿调度闸门失败: ${error.message}`, {
        taskId: task.id,
      });
      continue;
    }
    const resumeAt = new Date(state.resumeAt || 0).getTime();
    const delayMs = Math.max(0, resumeAt - Date.now());
    setTimeout(() => {
      executeTask(task, { source: "nas-cross-week-resume" }).catch((error) =>
        addLog("ERROR", "cron", `跨周十殿恢复失败: ${error.message}`, {
          taskId: task.id,
        }),
      );
    }, delayMs);
    addLog(
      "INFO",
      "cron",
      `已登记跨周十殿恢复：${task.name}，${new Date(resumeAt).toLocaleString(
        "zh-CN",
        { timeZone: "Asia/Shanghai", hour12: false },
      )}`,
      { taskId: task.id },
    );
  }
}

async function releaseBlockedNightmareGateAfterCleanup(teamId) {
  const runs = await dataStore.listNightmareRunStates?.();
  if (!runs) return [];
  const released = [];
  for (const state of Object.values(runs)) {
    if (state?.phase !== "blocked-cleanup" || !state.taskId) continue;
    const teamIds = new Set(
      (state.teamSnapshots || [])
        .filter((team) => state.teams?.[String(team.id)]?.status === "blocked")
        .map((team) => String(team.id)),
    );
    teamIds.add(String(state.blockedTeamId || state.teamId || ""));
    if (!teamIds.has(String(teamId))) continue;
    const task = await dataStore.getTask(state.taskId).catch(() => null);
    const teams = Object.fromEntries(
      Object.entries(state.teams || {}).map(([id, teamState]) => [
        id,
        String(id) === String(teamId) && teamState.status === "blocked"
          ? { ...teamState, status: "cleanup-confirmed" }
          : teamState,
      ]),
    );
    const remainingBlocked = Object.values(teams).filter(
      (teamState) => teamState.status === "blocked",
    );
    await dataStore.saveNightmareRunState?.({
      ...state,
      phase:
        remainingBlocked.length > 0
          ? "blocked-cleanup"
          : "stopped-after-cleanup",
      teams,
      success: false,
      stoppedAt:
        remainingBlocked.length > 0
          ? state.stoppedAt
          : new Date().toISOString(),
      blockedTeamId: remainingBlocked[0]?.id || null,
      blockedReason: remainingBlocked.length > 0 ? state.blockedReason : null,
    });
    if (remainingBlocked.length > 0) {
      addLog(
        "WARN",
        "nightmare",
        `队伍 ${teamId} 已手动清理，但仍有 ${remainingBlocked.length} 支异常队伍未确认解散`,
        { taskId: state.taskId, teamId },
      );
      continue;
    }
    nightmareSequenceGate.releaseOwner(state.taskId);
    released.push(state.taskId);
    addLog(
      "INFO",
      "nightmare",
      `手动清理队伍 ${teamId} 成功，已解除十殿调度闸门`,
      { taskId: state.taskId, teamId },
    );
    await logToDb(
      state.taskId,
      null,
      "nightmareGateReleased",
      "info",
      task
        ? `任务“${task.name}”的异常十殿收尾已清理，定时任务恢复执行`
        : `十殿任务 ${state.taskId} 的异常收尾已清理，定时任务恢复执行`,
      { source: "nas-manual", level: "info" },
    );
  }
  return released;
}

function registerCron(task) {
  if (cronJobs.has(task.id)) {
    cronJobs.get(task.id).stop();
  }
  // 兼容旧字段 cron_expression 和新字段 cron_expr
  const cronExpr = task.cron_expr || task.cron_expression;
  if (!task.enabled || !cronExpr) return;

  try {
    const job = cron.schedule(
      cronExpr,
      async () => {
        try {
          let runnableTask = task;
          const maintenance = getMaintenanceDelay(new Date());
          if (maintenance.delayMs > 0 && maintenance.resumeAt) {
            if (maintenanceWaitingTasks.has(task.id)) {
              addLog(
                "WARN",
                "cron",
                `任务“${task.name}”已在维护避让队列中，忽略重复触发`,
                { taskId: task.id },
              );
              return;
            }
            maintenanceWaitingTasks.add(task.id);
            const resumeText = maintenance.resumeAt.toLocaleString("zh-CN", {
              timeZone: "Asia/Shanghai",
              hour12: false,
            });
            const waitMessage = `周五维护避让：任务“${task.name}”将在 ${resumeText} 后补跑`;
            addLog("WARN", "cron", waitMessage, { taskId: task.id });
            await logToDb(
              task.id,
              null,
              "maintenanceDeferred",
              "info",
              waitMessage,
            );
            try {
              await sleep(maintenance.delayMs);
            } finally {
              maintenanceWaitingTasks.delete(task.id);
            }
            runnableTask = await dataStore.getTask(task.id);
            if (!runnableTask?.enabled) {
              addLog(
                "INFO",
                "cron",
                `维护结束后任务“${task.name}”已停用或删除，取消补跑`,
                { taskId: task.id },
              );
              return;
            }
            addLog(
              "INFO",
              "cron",
              `维护窗口已结束，开始补跑任务“${task.name}”`,
              { taskId: task.id },
            );
          }
          const gateWait = await nightmareSequenceGate.wait(task.id, {
            onWait: (ownerTaskId) => {
              const waitMessage = `十殿序列 ${ownerTaskId} 正在运行，任务“${task.name}”进入等待队列`;
              addLog("INFO", "cron", waitMessage, { taskId: task.id });
              void logToDb(
                task.id,
                null,
                "nightmareSequenceWait",
                "info",
                waitMessage,
                { source: "nas-cron", level: "info" },
              );
            },
          });
          if (!gateWait.shouldRun) {
            addLog(
              "INFO",
              "cron",
              `任务“${task.name}”已在十殿等待队列中，忽略重复触发`,
              { taskId: task.id },
            );
            return;
          }
          if (gateWait.waited) {
            runnableTask = await dataStore.getTask(task.id);
            if (!runnableTask?.enabled) {
              addLog(
                "INFO",
                "cron",
                `十殿序列结束，但任务“${task.name}”已停用，取消补跑`,
                { taskId: task.id },
              );
              return;
            }
            addLog("INFO", "cron", `十殿序列结束，开始补跑任务“${task.name}”`, {
              taskId: task.id,
            });
          }
          await executeTask(runnableTask, { source: "nas-cron" });
        } catch (err) {
          addLog("ERROR", "cron", `任务执行异常: ${task.name}`, {
            error: err.message,
          });
        }
      },
      { timezone: "Asia/Shanghai" },
    );
    cronJobs.set(task.id, job);
    addLog(
      "INFO",
      "cron",
      `注册定时任务: ${task.name} (${cronExpr} Asia/Shanghai)`,
    );
  } catch (err) {
    addLog("ERROR", "cron", `注册失败: ${task.name}`, { error: err.message });
  }
}

async function runDueStudyRetries() {
  const now = new Date();
  const dueRecords = await studyRetryStateStore.listDue(now);
  if (dueRecords.length === 0) return { status: "idle", accounts: [] };

  const enabledTokens = await dataStore.listTokens({ enabledOnly: true });
  const tokenMap = new Map(
    enabledTokens.map((token) => [String(token.id), token]),
  );
  const accounts = dueRecords
    .map((record) => tokenMap.get(String(record.tokenId)))
    .filter(Boolean);
  if (accounts.length === 0) {
    return { status: "skipped", accounts: [] };
  }

  const task = {
    id: "study-daily-retry",
    name: "答题每日补答",
    enabled: true,
    cron_expr: process.env.STUDY_RETRY_CRON || STUDY_RETRY_CRON,
    priority: 1,
    selected_tasks: ["batchStudy"],
    selected_tokens: accounts.map((token) => String(token.id)),
    options: {},
  };
  await logToDb(
    task.id,
    null,
    "studyRetryQueue",
    "info",
    `答题每日补答开始，共 ${accounts.length} 个账号：${accounts.map((token) => token.name).join("、")}`,
    { source: "nas-study-retry", level: "info" },
  );
  await executeTask(task, { source: "nas-study-retry" });
  return {
    status: "completed",
    accounts: accounts.map((token) => String(token.id)),
  };
}

async function init() {
  addLog("INFO", "server", "服务器启动中...");
  addLog(
    "INFO",
    "server",
    dataStore.kind === "local"
      ? `本地数据目录: ${dataStore.root}`
      : `Supabase: ${process.env.SUPABASE_URL}`,
  );

  await dataStore.init();
  const initialWeeklyState = await weeklyActivityStateStore.initialize();
  addLog(
    "INFO",
    "weeklyActivity",
    `周常状态：${initialWeeklyState.weekLabel}，活动阶段 ${initialWeeklyState.activityPhase}，怪异塔阶段 ${initialWeeklyState.towerPhase}`,
  );
  await pushSessionManager.restore();
  await schedulePausedNightmareResumes();
  await registerAllCrons();

  cron.schedule(
    "5 0 * * 5",
    async () => {
      try {
        const state = await refreshWeeklyActivityState({
          verifyGame: false,
          source: "friday-midnight",
        });
        addLog(
          "INFO",
          "weeklyActivity",
          `周五 00:05 周常刷新：${state.weekLabel}，怪异塔 ${state.towerPhase}`,
        );
      } catch (error) {
        addLog("ERROR", "weeklyActivity", `周五 00:05 周常刷新失败`, {
          error: error.message,
        });
      }
    },
    { timezone: "Asia/Shanghai" },
  );

  cron.schedule(
    "5 12 * * 5",
    async () => {
      try {
        const state = await refreshWeeklyActivityState({
          verifyGame: true,
          source: "friday-noon",
        });
        addLog(
          "INFO",
          "weeklyActivity",
          `周五 12:05 周常刷新：${state.weekLabel}，游戏校验 ${state.gameVerification.status}`,
        );
      } catch (error) {
        addLog("ERROR", "weeklyActivity", `周五 12:05 周常刷新失败`, {
          error: error.message,
        });
      }
    },
    { timezone: "Asia/Shanghai" },
  );

  cron.schedule(
    process.env.STUDY_RETRY_CRON || STUDY_RETRY_CRON,
    async () => {
      try {
        const result = await runDueStudyRetries();
        if (result.status === "completed") {
          addLog(
            "INFO",
            "studyRetry",
            `答题每日补答已处理 ${result.accounts.length} 个账号`,
          );
        }
      } catch (error) {
        addLog("ERROR", "studyRetry", `答题每日补答失败`, {
          error: error.message,
        });
      }
    },
    { timezone: "Asia/Shanghai" },
  );

  // 每天上海时间 00:00 删除前天及更早的日志，保留今天和昨天。
  cron.schedule(
    "0 0 * * *",
    async () => {
      addLog("INFO", "cron", "执行每日日志清理...");
      try {
        const deleted = await dataStore.deleteTaskLogsBefore(
          getShanghaiLogRetentionCutoff().toISOString(),
        );
        addLog("INFO", "cron", `已清理 ${deleted} 条旧任务日志`);
      } catch (err) {
        addLog("ERROR", "cron", "日志清理异常", { error: err.message });
      }
    },
    { timezone: "Asia/Shanghai" },
  );

  setInterval(
    async () => {
      addLog("INFO", "cron", "重新加载定时任务配置...");
      await registerAllCrons();
    },
    5 * 60 * 1000,
  );

  addLog("INFO", "server", "服务器就绪");
}

// ==================== API 路由 ====================

app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    time: new Date().toISOString(),
    activeCrons: cronJobs.size,
    logsInMemory: logs.length,
    storage: dataStore.kind,
  });
});

app.use(createAppAuthMiddleware());
// API routes accept either the shared API key or the authenticated web session.
app.use(
  "/api",
  createApiKeyMiddleware(
    () => process.env.API_KEY,
    (req) => req.appUserAuthenticated,
  ),
);

app.post("/api/cron/preview", (req, res) => {
  const preview = previewCronExpression(req.body?.cron_expr || req.body?.cron, {
    count: req.body?.count,
  });
  res.status(preview.valid ? 200 : 400).json(preview);
});

app.get("/api/batch-settings", async (req, res) => {
  try {
    const settings = await dataStore.getBatchSettings();
    res.json({
      ...settings,
      _initialized: await dataStore.hasBatchSettings(),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch("/api/batch-settings", async (req, res) => {
  try {
    res.json(await dataStore.updateBatchSettings(req.body));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get("/api/weekly-activity/state", async (req, res) => {
  try {
    res.json(await weeklyActivityStateStore.snapshot({ persist: false }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/weekly-activity/refresh", async (req, res) => {
  try {
    const state = await refreshWeeklyActivityState({
      verifyGame: Boolean(req.body?.verify_game),
      source: "api",
    });
    res.json(state);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/study-retry/status", async (req, res) => {
  try {
    const now = new Date();
    const accounts = await studyRetryStateStore.list(now);
    const dueAccounts = await studyRetryStateStore.listDue(now);
    res.json({
      status: "ok",
      timezone: "Asia/Shanghai",
      dateKey: getShanghaiDateKey(now),
      weekKey: getShanghaiWeekKey(now),
      attemptLimit: null,
      retryCron: process.env.STUDY_RETRY_CRON || STUDY_RETRY_CRON,
      dueTokenIds: dueAccounts.map((record) => record.tokenId),
      accounts,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/study/unmatched-questions", async (req, res) => {
  try {
    res.json({
      status: "ok",
      file: "data/study-unmatched-questions.json",
      questions: await studyQuestionReviewStore.list(),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/study/run", async (req, res) => {
  try {
    const tokenIds = [
      ...new Set((req.body?.token_ids || []).map(String).filter(Boolean)),
    ];
    if (tokenIds.length === 0) {
      return res.status(400).json({ error: "请至少选择一个答题账号" });
    }
    const accounts = await dataStore.listTokens({ enabledOnly: true });
    const enabledIds = new Set(accounts.map((account) => String(account.id)));
    const missing = tokenIds.filter((tokenId) => !enabledIds.has(tokenId));
    if (missing.length > 0) {
      return res.status(400).json({
        error: `账号不存在、已停用或尚未同步到服务器：${missing.join(", ")}`,
      });
    }

    const taskId = `study-manual-${randomUUID()}`;
    const task = {
      id: taskId,
      name: "手动一键答题",
      enabled: true,
      cron_expr: "0 0 1 1 *",
      priority: 10,
      selected_tasks: ["batchStudy"],
      selected_tokens: tokenIds,
      options: {},
    };
    executeTask(task, { source: "nas-manual" }).catch((error) =>
      addLog("ERROR", "study", `手动答题启动失败: ${error.message}`, {
        taskId,
      }),
    );
    res.status(202).json({
      status: "running",
      taskId,
      accountCount: tokenIds.length,
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

async function loadNightmareTeamById(teamId) {
  const settings = await dataStore.getBatchSettings();
  const team = (settings.nightmare?.teams || []).find(
    (entry) => String(entry.id) === String(teamId),
  );
  if (!team) throw new Error("十殿队伍配置不存在");
  return { settings, team };
}

const nightmareTeamStatusCache = new Map();
const nightmareTeamStatusRequests = new Map();

async function inspectNightmareTeamStatus(team, { force = false } = {}) {
  const cacheKey = String(team.id);
  const cached = nightmareTeamStatusCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.cachedAt < 4_000) {
    return cached.value;
  }
  if (runningNightmareTeams.has(cacheKey)) {
    return {
      teamId: team.id,
      status: "running",
      exists: true,
      checkedAt: new Date().toISOString(),
      message: "自动十殿任务正在运行",
    };
  }
  const leaderTokenId = String(team.leaderTokenId);
  if (!leaderTokenId) throw new Error("队伍尚未配置队长");
  if (tokenLockQueue.isLocked(leaderTokenId)) {
    return {
      teamId: team.id,
      status: "busy",
      exists: true,
      checkedAt: new Date().toISOString(),
      message: "队长账号正被其他任务占用，暂不连接查询",
    };
  }
  const lockTaskId = `nightmare-status:${team.id}`;
  await tokenLockQueue.acquire(leaderTokenId, lockTaskId);
  let client = null;
  try {
    const leader = (await dataStore.listTokens()).find(
      (entry) => String(entry.id) === leaderTokenId,
    );
    if (!leader || !leader.enabled) throw new Error("队长账号不存在或已停用");
    client = gameClientForToken(leader);
    await withTimeout(client.connect(12_000), 15_000, "连接队长账号");
    const roleResponse = await withTimeout(
      client.sendWithPromise("role_getroleinfo", {}, 10_000),
      12_000,
      "读取队长角色",
    );
    const roleId = Number(
      roleResponse?.role?.roleId ||
        roleResponse?.roleId ||
        expectedRoleIdFromToken(leader),
    );
    const mine = await withTimeout(
      client.sendWithPromise(
        "matchteam_getroleteaminfo",
        { roleID: roleId },
        8_000,
      ),
      10_000,
      "读取队长所在队伍",
    );
    const teams = Object.values(mine?.roleMTData?.gDMTData || {})
      .map((entry) => ({
        teamId: String(entry?.teamId || ""),
        teamCfgId: Number(entry?.teamCfgId || 0),
      }))
      .filter((entry) => entry.teamId);
    const current = teams.find((entry) => entry.teamCfgId === 1) || null;
    if (!current) {
      const value = {
        teamId: team.id,
        status: "none",
        exists: false,
        matchTeamId: null,
        roomId: null,
        checkedAt: new Date().toISOString(),
        members: [],
        preparedCount: 0,
        memberCount: 0,
      };
      nightmareTeamStatusCache.set(cacheKey, {
        cachedAt: Date.now(),
        value,
      });
      return value;
    }
    const teamResponse = await withTimeout(
      client.sendWithPromise(
        "matchteam_getteaminfo",
        { teamId: current.teamId },
        8_000,
      ),
      10_000,
      "读取队伍成员状态",
    );
    const teamInfo = teamResponse?.teamInfo || {};
    const members = (teamInfo.fightRoleBase || []).map((entry) => ({
      roleId: Number(entry.roleId || 0),
      name: entry.name || "",
      prepared: Number(entry.prepared || 0) === 1,
      power: Number(entry.power || 0),
    }));
    const configuredMain = (await dataStore.listTokens()).find(
      (entry) => String(entry.id) === String(team.mainTokenId),
    );
    const expectedMainRoleId = expectedRoleIdFromToken(configuredMain) || 0;
    if (
      expectedMainRoleId &&
      !(teamInfo.fightRoleBase || []).some((entry) =>
        nightmareMemberMatchesRole(entry, expectedMainRoleId),
      )
    ) {
      await withTimeout(
        client.sendWithPromise(
          "matchteam_dismiss",
          { teamId: current.teamId },
          8_000,
        ),
        10_000,
        "解散主力已退出的队伍",
      );
      const value = {
        teamId: team.id,
        status: "none",
        exists: false,
        matchTeamId: null,
        roomId: null,
        checkedAt: new Date().toISOString(),
        members: [],
        preparedCount: 0,
        memberCount: 0,
        autoDisbanded: true,
        message: "主力已退出队伍，系统已自动解散",
      };
      nightmareTeamStatusCache.set(cacheKey, {
        cachedAt: Date.now(),
        value,
      });
      return value;
    }
    const preparedCount = members.filter((entry) => entry.prepared).length;
    const expectedNonLeaders = Math.max(0, members.length - 1);
    let roomId = null;
    let currentLayer = 0;
    try {
      const nightmare = await withTimeout(
        client.sendWithPromise("nightmare_getroleinfo", { roleId }, 8_000),
        6_000,
        "读取十殿房间状态",
      );
      const info = nightmare?.nightMareData || nightmare || {};
      roomId = info.roomId ? String(info.roomId) : null;
      currentLayer = Number(info.curMonsterCfgId || 0);
    } catch {
      // Team status remains useful even when nightmare role info is unavailable.
    }
    const allPrepared =
      members.length >= 2 && preparedCount >= expectedNonLeaders;
    const value = {
      teamId: team.id,
      status: roomId ? "challenge" : allPrepared ? "ready" : "team",
      exists: true,
      matchTeamId: current.teamId,
      roomId,
      currentLayer,
      checkedAt: new Date().toISOString(),
      members,
      memberCount: members.length,
      preparedCount: Math.max(0, preparedCount),
      allPrepared,
    };
    nightmareTeamStatusCache.set(cacheKey, {
      cachedAt: Date.now(),
      value,
    });
    return value;
  } finally {
    client?.disconnect();
    tokenLockQueue.release(leaderTokenId, lockTaskId);
  }
}

async function prepareNightmareTeamManually(team) {
  const accountIds = getNightmareTeamAccountIds(team);
  if (accountIds.length < 2 || accountIds.length > 5) {
    throw new Error("十殿队伍人数必须为 2～5 人");
  }
  const key = String(team.id);
  const taskId = `nightmare-manual-${key}`;
  const runId = randomUUID();
  const writeLog = (message, type = "info", token = null) =>
    writeManualNightmareLog({
      taskId,
      runId,
      teamId: team.id,
      message,
      type,
      token,
    });
  if (runningNightmareTeams.has(key)) {
    await writeLog("手动创建队伍失败：该十殿队伍正在运行", "error");
    throw new Error("该十殿队伍正在运行");
  }
  runningNightmareTeams.add(key);
  let clients = new Map();
  let lease = null;
  try {
    await writeLog(
      `=== 开始手动创建/准备十殿队伍：${team.name || team.id} ===`,
      "info",
    );
    lease = await tokenLockQueue.acquireAll(
      accountIds,
      `manual-prepare:${key}`,
    );
    await tokenRefreshManager.run({ tokenIds: accountIds });
    const allowed = new Set(accountIds.map(String));
    const tokens = (await dataStore.listTokens({ enabledOnly: true })).filter(
      (token) => allowed.has(String(token.id)),
    );
    if (tokens.length !== accountIds.length) {
      throw new Error("十殿队伍中有账号不存在或已停用");
    }
    const connected = await connectNightmareClients(tokens, {
      runId,
      source: "nas-manual",
      addTaskRunLog: async (message, options = {}) => {
        await writeLog(message, options.type || "info", options.token);
      },
    });
    clients = connected.clients;
    const runner = new NightmareRunner({
      clients,
      tokens: connected.tokensById,
      log: (message, type = "info") => {
        void writeLog(message, type);
      },
    });
    const result = await runner.prepareWithRetry(team, {
      maxAttempts: NIGHTMARE_PREPARATION_ATTEMPTS,
    });
    await writeLog(
      `=== 手动创建/准备十殿队伍完成：游戏队伍 ${result.teamId}，可用成员 ${result.activeTokenIds.length} 人 ===`,
      "success",
    );
    return result;
  } catch (error) {
    await writeLog(`手动创建/准备十殿队伍失败：${error.message}`, "error");
    throw error;
  } finally {
    disconnectNightmareClients(clients);
    lease?.release();
    runningNightmareTeams.delete(key);
  }
}

async function disbandNightmareTeamManually(team) {
  const accountIds = getNightmareTeamAccountIds(team);
  const key = String(team.id);
  const taskId = `nightmare-manual-${key}`;
  const runId = randomUUID();
  const writeLog = (message, type = "info", token = null) =>
    writeManualNightmareLog({
      taskId,
      runId,
      teamId: team.id,
      message,
      type,
      token,
    });
  if (runningNightmareTeams.has(key)) {
    await writeLog("手动解散队伍失败：该十殿队伍正在运行", "error");
    throw new Error("该十殿队伍正在运行，不能手动解散");
  }
  runningNightmareTeams.add(key);
  let clients = new Map();
  let lease = null;
  try {
    await writeLog(
      `=== 开始手动解散十殿队伍：${team.name || team.id} ===`,
      "info",
    );
    lease = await tokenLockQueue.acquireAll(
      accountIds,
      `manual-disband:${key}`,
    );
    await tokenRefreshManager.run({ tokenIds: accountIds });
    const allowed = new Set(accountIds.map(String));
    const tokens = (await dataStore.listTokens({ enabledOnly: true })).filter(
      (token) => allowed.has(String(token.id)),
    );
    if (tokens.length !== accountIds.length) {
      throw new Error("十殿队伍中有账号不存在或已停用");
    }
    const connected = await connectNightmareClients(tokens, {
      runId,
      source: "nas-manual",
      addTaskRunLog: async (message, options = {}) => {
        await writeLog(message, options.type || "info", options.token);
      },
    });
    clients = connected.clients;
    const arenaFormations = getArenaFormationMap(tokens);
    const runner = new NightmareRunner({
      clients,
      tokens: connected.tokensById,
      arenaFormations,
      log: (message, type = "info") => {
        void writeLog(message, type);
      },
    });
    runner.leaderTokenId = String(team.leaderTokenId);
    await runner.initializeRoleIds();
    const current = await runner.currentNightmareTeam(team.leaderTokenId);
    const matchTeamId = String(current?.teamId || "");
    await runner.findExistingRoom(team);
    await runner.dismissChallenge(team);
    const arenaRestore = await runner.restoreFormations();
    nightmareTeamStatusCache.delete(key);
    await writeLog(
      `=== 手动解散完成：游戏队伍 ${matchTeamId || "无"}，竞技场阵容恢复成功 ${arenaRestore.restored.length}/${tokens.length} 人${
        arenaRestore.failed.length > 0
          ? `，失败：${arenaRestore.failed
              .map(
                (entry) =>
                  `${
                    tokens.find(
                      (token) => String(token.id) === String(entry.tokenId),
                    )?.name || entry.tokenId
                  }→阵容${entry.target}`,
              )
              .join("、")}`
          : ""
      } ===`,
      arenaRestore.success ? "success" : "warning",
    );
    return {
      ok: true,
      alreadyDisbanded: !matchTeamId,
      teamId: team.id,
      matchTeamId: matchTeamId || null,
      arenaFormations,
      arenaRestore,
    };
  } catch (error) {
    await writeLog(`手动解散十殿队伍失败：${error.message}`, "error");
    throw error;
  } finally {
    disconnectNightmareClients(clients);
    lease?.release();
    runningNightmareTeams.delete(key);
  }
}

app.get("/api/nightmare/status", async (req, res) => {
  try {
    res.json({
      runningTeamIds: [...runningNightmareTeams],
      scheduledGate: nightmareSequenceGate.snapshot(),
      runs: (await dataStore.listNightmareRunStates?.()) || {},
      accountLocks: tokenLockQueue.snapshot(),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/nightmare/teams/:id/status", async (req, res) => {
  try {
    const { team } = await loadNightmareTeamById(req.params.id);
    const teamId = String(team.id);
    let request = nightmareTeamStatusRequests.get(teamId);
    if (!request) {
      request = inspectNightmareTeamStatus(team, {
        force: req.query.refresh === "1",
      }).finally(() => {
        nightmareTeamStatusRequests.delete(teamId);
      });
      nightmareTeamStatusRequests.set(teamId, request);
    }
    const status = await request;
    res.json(status);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.patch("/api/nightmare/settings", async (req, res) => {
  try {
    const validation = validateNightmareSettings(req.body?.nightmare);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors.join("；") });
    }
    const settings = await dataStore.updateBatchSettings({
      nightmare: validation.settings,
    });
    res.json({ ok: true, nightmare: settings.nightmare });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/nightmare/teams/:id/prepare", async (req, res) => {
  try {
    const { team } = await loadNightmareTeamById(req.params.id);
    const result = await prepareNightmareTeamManually(team);
    nightmareTeamStatusCache.delete(String(team.id));
    res.json({ ok: true, teamId: team.id, ...result });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/nightmare/teams/:id/disband", async (req, res) => {
  try {
    const { team } = await loadNightmareTeamById(req.params.id);
    const result = await disbandNightmareTeamManually(team);
    nightmareTeamStatusCache.delete(String(team.id));
    await releaseBlockedNightmareGateAfterCleanup(team.id);
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/nightmare/teams/:id/start", async (req, res) => {
  try {
    const { settings, team } = await loadNightmareTeamById(req.params.id);
    if (nightmareSequenceGate.isActive()) {
      return res.status(409).json({
        error: "十殿序列或其他十殿任务正在运行，请等待结束后再立即执行",
      });
    }
    const validation = validateNightmareSettings(settings.nightmare);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors.join("；") });
    }
    const taskId = `nightmare-manual-${team.id}`;
    if (
      runningTasks.has(taskId) ||
      runningNightmareTeams.has(String(team.id))
    ) {
      return res.status(409).json({ error: "该十殿队伍正在运行" });
    }
    const pseudoTask = {
      id: taskId,
      name: `手动-${team.name}`,
      enabled: true,
      cron_expr: "0 0 1 1 *",
      selected_tasks: ["nightmareChallenge"],
      selected_tokens: getNightmareTeamAccountIds(team),
      options: {
        nightmare: settings.nightmare,
        nightmareTeamId: team.id,
        nightmareSingleTeam: true,
      },
    };
    nightmareTeamStatusCache.delete(String(team.id));
    executeTask(pseudoTask, { source: "nas-manual" }).catch((error) =>
      addLog("ERROR", "nightmare", `手动十殿启动失败: ${error.message}`, {
        teamId: team.id,
      }),
    );
    res.json({ status: "running", teamId: team.id, teamName: team.name });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

const handleNightmareStarManual = async (
  req,
  res,
  { drawOnly = false } = {},
) => {
  try {
    const taskId = "nightmare-star-manual";
    const actionName = drawOnly ? "十殿星级挑战抽奖" : "十殿星级挑战";
    if (nightmareStarManualPending || runningTasks.has(taskId)) {
      return res.status(409).json({
        error: `${actionName}正在执行或排队中，请勿重复启动`,
      });
    }
    const requestedTokenIds = [
      ...new Set((req.body?.token_ids || []).map(String).filter(Boolean)),
    ];
    if (requestedTokenIds.length === 0) {
      return res.status(400).json({
        error: `请至少选择一个要执行${drawOnly ? "星级挑战抽奖" : "星级挑战"}的账号`,
      });
    }
    const enabledTokens = await dataStore.listTokens({ enabledOnly: true });
    const enabledTokenIds = new Set(
      enabledTokens.map((token) => String(token.id)),
    );
    const unavailableTokenIds = requestedTokenIds.filter(
      (tokenId) => !enabledTokenIds.has(tokenId),
    );
    if (unavailableTokenIds.length > 0) {
      return res.status(400).json({
        error: `以下账号不存在或已停用：${unavailableTokenIds.join(", ")}`,
      });
    }
    const settings = await dataStore.getBatchSettings();
    const tokenIds = requestedTokenIds;
    nightmareStarManualPending = true;
    const pseudoTask = {
      id: taskId,
      name: `手动-${actionName}`,
      enabled: true,
      cron_expr: "0 0 1 1 *",
      selected_tasks: ["nightmareStarChallenge"],
      selected_tokens: tokenIds,
      options: {
        nightmare: settings.nightmare,
        nightmareStarManual: true,
        nightmareStarDrawOnly: drawOnly,
      },
    };
    executeTask(pseudoTask, { source: "nas-manual" })
      .catch((error) =>
        addLog("ERROR", "nightmare", `手动${actionName}失败: ${error.message}`),
      )
      .finally(() => {
        nightmareStarManualPending = false;
      });
    addLog(
      "INFO",
      "nightmare",
      `手动${actionName}已启动，共 ${tokenIds.length} 个账号`,
      { taskId },
    );
    res.status(202).json({
      status: "running",
      taskId,
      accountCount: tokenIds.length,
    });
  } catch (error) {
    nightmareStarManualPending = false;
    res.status(400).json({ error: error.message });
  }
};

app.post("/api/nightmare/star-challenge", (req, res) =>
  handleNightmareStarManual(req, res),
);
app.post("/api/nightmare/star-lottery", (req, res) =>
  handleNightmareStarManual(req, res, { drawOnly: true }),
);

app.post("/api/nightmare/lottery", async (req, res) => {
  try {
    const taskId = "nightmare-lottery-manual";
    if (nightmareLotteryManualPending || runningTasks.has(taskId)) {
      return res.status(409).json({
        error: "十殿抽奖正在执行或排队中，请勿重复启动",
      });
    }
    const requestedTokenIds = [
      ...new Set((req.body?.token_ids || []).map(String).filter(Boolean)),
    ];
    if (requestedTokenIds.length === 0) {
      return res.status(400).json({
        error: "请至少选择一个要执行十殿抽奖的账号",
      });
    }
    const enabledTokens = await dataStore.listTokens({ enabledOnly: true });
    const enabledTokenIds = new Set(
      enabledTokens.map((token) => String(token.id)),
    );
    const unavailableTokenIds = requestedTokenIds.filter(
      (tokenId) => !enabledTokenIds.has(tokenId),
    );
    if (unavailableTokenIds.length > 0) {
      return res.status(400).json({
        error: `以下账号不存在或已停用：${unavailableTokenIds.join(", ")}`,
      });
    }
    const settings = await dataStore.getBatchSettings();
    nightmareLotteryManualPending = true;
    const pseudoTask = {
      id: taskId,
      name: "手动-十殿抽奖",
      enabled: true,
      cron_expr: "0 0 1 1 *",
      selected_tasks: ["nightmareAutoLottery"],
      selected_tokens: requestedTokenIds,
      options: {
        nightmare: settings.nightmare,
        nightmareLotteryManual: true,
      },
    };
    executeTask(pseudoTask, { source: "nas-manual" })
      .catch((error) =>
        addLog("ERROR", "nightmare", `手动十殿抽奖失败: ${error.message}`),
      )
      .finally(() => {
        nightmareLotteryManualPending = false;
      });
    addLog(
      "INFO",
      "nightmare",
      `手动十殿抽奖已启动，共 ${requestedTokenIds.length} 个账号`,
      { taskId },
    );
    res.status(202).json({
      status: "running",
      taskId,
      accountCount: requestedTokenIds.length,
    });
  } catch (error) {
    nightmareLotteryManualPending = false;
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/nightmare/charm-purchase", async (req, res) => {
  try {
    const tokenIds = [
      ...new Set((req.body?.token_ids || []).map(String).filter(Boolean)),
    ];
    if (tokenIds.length === 0) {
      return res.status(400).json({ error: "请至少选择一个抢符账号" });
    }
    const settings = await dataStore.getBatchSettings();
    const taskId = `nightmare-charm-manual-${Date.now()}`;
    const pseudoTask = {
      id: taskId,
      name: "手动-抢十殿符咒",
      enabled: true,
      cron_expr: "0 0 1 1 *",
      selected_tasks: ["nightmareCharmPurchase"],
      selected_tokens: tokenIds,
      options: { nightmare: settings.nightmare },
    };
    executeTask(pseudoTask, { source: "nas-manual" }).catch((error) =>
      addLog("ERROR", "nightmare", `手动抢符启动失败: ${error.message}`),
    );
    res.json({ status: "running", taskId });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

/** Acquire the shared account lock without stealing an active task or manual lease. */
async function acquireLineupLock(tokenId, purpose) {
  const id = String(tokenId || "");
  if (!id) throw new Error("缺少 token_id");
  if (tokenLockQueue.isLocked(id)) {
    const error = new Error(`账号正被 ${tokenLockQueue.holder(id) || "其他任务"} 占用`);
    error.code = "LINEUP_ACCOUNT_BUSY";
    throw error;
  }
  const holder = `lineup:${purpose}:${randomUUID()}`;
  await tokenLockQueue.acquire(id, holder);
  return () => tokenLockQueue.release(id, holder);
}

async function withLineupClient(tokenId, purpose, callback) {
  const release = await acquireLineupLock(tokenId, purpose);
  let client;
  try {
    const token = await dataStore.getToken(String(tokenId));
    if (!token) throw new Error("账号不存在");
    client = gameClientForToken(token);
    await client.connect(15_000);
    return await callback(client, token);
  } finally {
    try { client?.disconnect(); } catch {}
    release();
  }
}

app.post("/api/lineup/preview", async (req, res) => {
  try {
    const tokenId = String(req.body?.token_id || req.body?.tokenId || "");
    const preview = await withLineupClient(tokenId, "preview", async (client) => {
      const role = await client.sendWithPromise("role_getroleinfo", {}, 12_000);
      const wanted = normalizeTargetPreset(
        req.body?.target,
        req.body?.target_selector || req.body?.targetSelector || {},
      );
      return createPreview(role, wanted, { protectedHeroIds: req.body?.protected_hero_ids || req.body?.protectedHeroIds || [], weights: req.body?.weights || {} });
    });
    res.json(preview);
  } catch (error) { res.status(error.code === "LINEUP_ACCOUNT_BUSY" ? 409 : 400).json({ error: error.message }); }
});

app.post("/api/lineup/runs", async (req, res) => {
  try {
    if (req.body?.confirm !== true) throw new Error("必须设置 confirm:true");
    const tokenId = String(req.body?.token_id || req.body?.tokenId || "");
    const result = await withLineupClient(tokenId, "execute", async (client) => {
      const executor = new LineupExecutor({ client, runStore: lineupRunStore });
      const events = [];
      const completed = await executor.execute({ tokenId, target: req.body?.target, targetSelector: req.body?.target_selector || req.body?.targetSelector || {}, protectedHeroIds: req.body?.protected_hero_ids || req.body?.protectedHeroIds || [], weights: req.body?.weights || {}, planHash: req.body?.plan_hash || req.body?.planHash, confirm: true, onEvent: (event) => { if (events.length < 2_000) events.push(event); } });
      return { ...completed, events };
    });
    res.json({ id: result.id, status: result.status, verification: result.verification, preview: result.preview, events: result.events, run: result.runs });
  } catch (error) { res.status(error.code === "LINEUP_ACCOUNT_BUSY" ? 409 : 400).json({ error: error.message, operation_id: error.operationId, rollback: error.rollback }); }
});

app.get("/api/lineup/runs", async (req, res) => {
  try {
    res.json((await lineupRunStore.list()).map(({ id, tokenId, roleId, status, phase, targetName, createdAt, updatedAt, actions, initialPreview }) => ({ id, tokenId, roleId, status, phase, targetName, createdAt, updatedAt, actionCount: Array.isArray(actions) ? actions.length : 0, plannedActionCount: Array.isArray(initialPreview?.actions) ? initialPreview.actions.length : 0 })));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
app.post("/api/lineup/runs/:id/recover", async (req, res) => {
  try {
    const existing = await lineupRunStore.get(req.params.id);
    if (!existing) return res.status(404).json({ error: "运行记录不存在" });
    const result = await withLineupClient(existing.tokenId, "recover", async (client) => {
      const executor = new LineupExecutor({ client, runStore: lineupRunStore });
      return executor.recover(req.params.id);
    });
    res.json(result);
  } catch (error) { res.status(error.code === "LINEUP_ACCOUNT_BUSY" ? 409 : 400).json({ error: error.message }); }
});

app.get("/api/lineup/runs/:id", async (req, res) => {
  try {
    const run = await lineupRunStore.get(req.params.id);
    if (!run) return res.status(404).json({ error: "运行记录不存在" });
    delete run.beforeSnapshot;
    res.json(run);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/tasks/runtime", (req, res) => {
  const lockHolders = tokenLockQueue.snapshot();
  res.json({
    runningTaskIds: [...runningTasks],
    manualLeases: manualLeaseManager.list(),
    pushing: pushSessionManager.status(),
    accountLocks: Object.entries(lockHolders).map(([tokenId, holder]) => ({
      token_id: tokenId,
      holder,
    })),
  });
});

app.get("/api/manual-leases", (req, res) => {
  res.json(manualLeaseManager.list());
});

app.post("/api/manual-leases", async (req, res) => {
  try {
    const tokenIds = [...new Set((req.body?.token_ids || []).map(String))];
    const accounts = await dataStore.listTokens({ enabledOnly: true });
    const allowed = new Set(accounts.map((account) => String(account.id)));
    const missing = tokenIds.filter((tokenId) => !allowed.has(tokenId));
    if (missing.length > 0) {
      return res.status(400).json({
        error: `账号不存在或已停用：${missing.join(", ")}`,
      });
    }
    const lease = await manualLeaseManager.acquire(tokenIds, {
      ttlMs: req.body?.ttl_ms || req.body?.ttlMs,
      owner: req.body?.owner,
    });
    res.json(lease);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/pushing/runs", async (req, res) => {
  try {
    const state = await pushSessionManager.start({
      tokenIds: Array.isArray(req.body?.token_ids)
        ? req.body.token_ids
        : req.body?.tokenIds,
      options: req.body?.options,
      requestedBy: req.body?.requested_by || req.body?.requestedBy,
    });
    res.status(202).json(state);
  } catch (error) {
    res.status(error.statusCode || 400).json({ error: error.message });
  }
});

app.get("/api/pushing/status", (req, res) => {
  res.json(pushSessionManager.status());
});

app.get("/api/pushing/runs/:id", (req, res) => {
  const state = pushSessionManager.get(req.params.id);
  if (!state) return res.status(404).json({ error: "推图会话不存在" });
  res.json(state);
});

app.post("/api/pushing/runs/:id/stop", async (req, res) => {
  try {
    const state = await pushSessionManager.stop(
      req.params.id,
      req.body?.reason,
    );
    res.json(state);
  } catch (error) {
    res.status(error.statusCode || 400).json({ error: error.message });
  }
});

app.post("/api/pushing/runs/:id/use-torch", async (req, res) => {
  try {
    const result = await pushSessionManager.requestTorch(req.params.id, {
      tokenIds: Array.isArray(req.body?.token_ids)
        ? req.body.token_ids
        : req.body?.tokenIds,
      itemId: req.body?.item_id ?? req.body?.itemId,
      quantity: req.body?.quantity,
    });
    res.status(202).json(result);
  } catch (error) {
    res.status(error.statusCode || 400).json({ error: error.message });
  }
});

app.post("/api/manual-leases/:id/heartbeat", (req, res) => {
  const lease = manualLeaseManager.heartbeat(req.params.id, {
    ttlMs: req.body?.ttl_ms || req.body?.ttlMs,
  });
  if (!lease) return res.status(404).json({ error: "手动租约不存在或已过期" });
  res.json(lease);
});

app.delete("/api/manual-leases/:id", (req, res) => {
  const released = manualLeaseManager.release(req.params.id);
  if (!released) return res.status(404).json({ error: "手动租约不存在" });
  res.json({ ok: true });
});

app.post("/api/logs/db/batch", async (req, res) => {
  try {
    const logs = Array.isArray(req.body?.logs) ? req.body.logs : [];
    if (logs.length === 0) return res.json({ accepted: 0, logs: [] });
    if (logs.length > 500) {
      return res.status(400).json({ error: "单次最多写入 500 条日志" });
    }
    const normalized = logs.map((entry) => normalizeClientTaskLog(entry));
    const created = await dataStore.appendTaskLogs(normalized);
    res.json({ accepted: created.length, logs: created });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get("/api/tokens", async (req, res) => {
  try {
    res.json(await dataStore.listTokens());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/tokens/:id/game-bin", async (req, res) => {
  try {
    const token = (await dataStore.listTokens()).find(
      (entry) => String(entry.id) === String(req.params.id),
    );
    if (!token) return res.status(404).json({ error: "账号不存在" });
    const credential = await dataStore.getTokenRefreshCredential?.(
      req.params.id,
    );
    if (!credential?.bin) {
      return res.status(404).json({ error: "服务器未保存该账号的 BIN" });
    }
    const body = Buffer.isBuffer(credential.bin)
      ? credential.bin
      : Buffer.from(credential.bin);
    if (body.length === 0 || body.length > 2 * 1024 * 1024) {
      return res.status(422).json({ error: "账号 BIN 数据无效" });
    }
    res.set({
      "Cache-Control": "no-store, private",
      "Content-Disposition": 'attachment; filename="game.bin"',
      "Content-Length": String(body.length),
      "Content-Type": "application/octet-stream",
      Expires: "0",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(body);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/tokens", async (req, res) => {
  try {
    const created = await dataStore.createToken(req.body);
    res.json([created]);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.patch("/api/tokens/:id", async (req, res) => {
  try {
    const updated = await dataStore.updateToken(req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: "账号不存在" });
    res.json([updated]);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.put("/api/tokens/:id/refresh-credential", async (req, res) => {
  try {
    const account = await dataStore.getToken(req.params.id);
    if (!account) return res.status(404).json({ error: "账号不存在" });
    const encoded = String(req.body?.bin_base64 || "");
    if (!encoded) throw new Error("缺少 BIN 登录凭据");
    if (encoded.length > 2_700_000) throw new Error("BIN 登录凭据过大");
    const bin = Buffer.from(encoded, "base64");
    if (bin.length < 32 || bin.length > 2_000_000) {
      throw new Error("BIN 登录凭据格式错误");
    }
    const credential = await dataStore.saveTokenRefreshCredential(
      req.params.id,
      bin,
    );
    const refresh = await tokenRefreshManager.run({
      tokenIds: [req.params.id],
      force: true,
    });
    if (refresh.failed) {
      return res.status(422).json({
        ok: false,
        error: "BIN 已保存，但刷新后的角色身份校验失败",
        ...credential,
        refresh,
      });
    }
    res.json({ ok: true, ...credential, refresh });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.delete("/api/tokens/:id", async (req, res) => {
  try {
    await dataStore.deleteToken(req.params.id);
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get("/api/token-refresh/status", async (req, res) => {
  try {
    res.json(await tokenRefreshManager.status());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/token-refresh/run", async (req, res) => {
  try {
    const result = await tokenRefreshManager.run({
      tokenIds: Array.isArray(req.body?.token_ids) ? req.body.token_ids : null,
      force: Boolean(req.body?.force),
    });
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get("/api/tasks", async (req, res) => {
  try {
    const tasks = await dataStore.listTasks();
    res.json(
      tasks.map((task) => {
        const cronExpression = task.cron_expr || task.cron_expression;
        const taskKeys = parseTaskKeys(task);
        const next = task.enabled
          ? isMonthEndTopUpTask(taskKeys)
            ? getNextMonthEndCronRun(cronExpression)
            : getNextCronRun(cronExpression)
          : null;
        return {
          ...redactTaskSecret(task),
          next_run_at: next ? next.toISOString() : null,
          running: runningTasks.has(task.id),
        };
      }),
    );
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/tasks", async (req, res) => {
  try {
    const cronExpr =
      req.body.cron_expr || req.body.cron_expression || req.body.cron;
    const preview = previewCronExpression(cronExpr);
    if (!preview.valid) {
      return res.status(400).json({ error: preview.message });
    }
    const nightmareScheduleError = validateNightmareSequenceCron(
      req.body,
      preview.normalized,
    );
    if (nightmareScheduleError) {
      return res.status(400).json({ error: nightmareScheduleError });
    }
    const created = await dataStore.createTask({
      ...req.body,
      cron_expr: preview.normalized,
    });
    registerCron(created);
    res.json([redactTaskSecret(created)]);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.patch("/api/tasks/:id", async (req, res) => {
  try {
    const current = await dataStore.getTask(req.params.id);
    if (!current) return res.status(404).json({ error: "任务不存在" });
    const cronExpr =
      req.body.cron_expr ||
      req.body.cron_expression ||
      req.body.cron ||
      current.cron_expr ||
      current.cron_expression;
    const preview = previewCronExpression(cronExpr);
    if (!preview.valid) {
      return res.status(400).json({ error: preview.message });
    }
    const nightmareScheduleError = validateNightmareSequenceCron(
      {
        ...current,
        ...req.body,
        selected_tasks:
          req.body.selected_tasks !== undefined
            ? req.body.selected_tasks
            : current.selected_tasks,
      },
      preview.normalized,
    );
    if (nightmareScheduleError) {
      return res.status(400).json({ error: nightmareScheduleError });
    }
    const mergedOptions = {
      ...(current.options || {}),
      ...(req.body.options || {}),
    };
    if (
      mergedOptions.securityPassword === REDACTED_SECRET &&
      current.options?.securityPassword
    ) {
      mergedOptions.securityPassword = current.options.securityPassword;
    }
    const updated = await dataStore.updateTask(req.params.id, {
      ...req.body,
      cron_expr: preview.normalized,
      options: mergedOptions,
    });
    await registerAllCrons();
    res.json([redactTaskSecret(updated)]);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.delete("/api/tasks/:id", async (req, res) => {
  try {
    await dataStore.deleteTask(req.params.id);
    nightmareSequenceGate.releaseOwner(req.params.id);
    if (typeof dataStore.deleteNightmareRunState === "function") {
      await dataStore.deleteNightmareRunState(req.params.id).catch(() => {});
    }
    await registerAllCrons();
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/tasks/:id/run", async (req, res) => {
  const task = await dataStore.getTask(req.params.id);
  if (!task) return res.status(404).json({ error: "任务不存在" });
  if (runningTasks.has(task.id)) {
    return res.status(409).json({ error: "任务正在执行" });
  }
  executeTask(task, { source: "nas-manual" }).catch((err) =>
    addLog("ERROR", "api", `手动执行失败: ${err.message}`),
  );
  res.json({ status: "running", task: task.name });
});

app.post("/api/tasks/:id/run-once", async (req, res) => {
  const task = await dataStore.getTask(req.params.id);
  if (!task) return res.status(404).json({ error: "任务不存在" });
  if (!task.enabled) {
    return res.json({ status: "skipped", reason: "task_disabled" });
  }
  if (runningTasks.has(task.id)) {
    return res.status(409).json({ error: "任务正在执行" });
  }
  if (
    task.last_run_at &&
    shanghaiDateKey(new Date(task.last_run_at)) === shanghaiDateKey()
  ) {
    return res.json({ status: "skipped", reason: "already_run_today" });
  }

  executeTask(task, { source: "nas-scheduler" }).catch((err) =>
    addLog("ERROR", "scheduler", `定时兜底执行失败: ${err.message}`, {
      taskId: task.id,
    }),
  );
  res.json({ status: "running", task: task.name });
});

app.post("/api/tasks/:id/run-if-due", async (req, res) => {
  const minIntervalMinutes = Math.max(
    Number.parseInt(req.query.minIntervalMinutes) || 285,
    60,
  );
  const task = await dataStore.getTask(req.params.id);
  if (!task) return res.status(404).json({ error: "任务不存在" });
  if (!task.enabled) {
    return res.json({ status: "skipped", reason: "task_disabled" });
  }
  if (runningTasks.has(task.id)) {
    return res.status(409).json({ error: "任务正在执行" });
  }
  if (
    task.last_run_at &&
    Date.now() - new Date(task.last_run_at).getTime() <
      minIntervalMinutes * 60 * 1000
  ) {
    return res.json({ status: "skipped", reason: "interval_not_elapsed" });
  }

  executeTask(task, { source: "nas-scheduler" }).catch((err) =>
    addLog("ERROR", "scheduler", `间隔任务兜底执行失败: ${err.message}`, {
      taskId: task.id,
    }),
  );
  res.json({ status: "running", task: task.name });
});

app.get("/api/logs", (req, res) => {
  const limit = Math.min(Number.parseInt(req.query.limit) || 100, LOG_MAX);
  res.json(logs.slice(0, limit));
});

app.get("/api/logs/db", async (req, res) => {
  const limit = Math.min(Number.parseInt(req.query.limit) || 100, 5000);
  const status =
    typeof req.query.status === "string" && req.query.status.trim()
      ? req.query.status.trim()
      : null;
  const taskId =
    typeof req.query.task_id === "string" && req.query.task_id.trim()
      ? req.query.task_id.trim()
      : null;
  const runId =
    typeof req.query.run_id === "string" && req.query.run_id.trim()
      ? req.query.run_id.trim()
      : null;
  try {
    res.json(await dataStore.listTaskLogs(limit, { status, taskId, runId }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/task-definitions", (req, res) => {
  const list = Object.entries(TASK_DEFINITIONS)
    .filter(([, definition]) => !definition.hiddenFromPicker)
    .map(([key, definition]) => ({
      key,
      name: definition.name,
      group: definition.group || "other",
      description: definition.description || "",
      commands: definition.commands?.map((command) => command.cmd) || [],
      options: definition.options || [],
      mode: definition.run ? "custom" : "commands",
    }));
  res.json(list);
});

const frontendDir = path.resolve(
  process.env.FRONTEND_DIR || path.join(__dirname, "public"),
);
const frontendIndex = path.join(frontendDir, "index.html");
if (fs.existsSync(frontendIndex)) {
  app.use(
    express.static(frontendDir, {
      index: false,
      maxAge: process.env.NODE_ENV === "production" ? "1h" : 0,
    }),
  );
  app.get("*", (req, res, next) => {
    if (req.path === "/health" || req.path.startsWith("/api/")) {
      return next();
    }
    res.sendFile(frontendIndex);
  });
}

const PORT = process.env.PORT || 3000;
let shuttingDown = false;
async function shutdownPushCheckpoint(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  addLog("INFO", "server", `收到 ${signal}，保存服务器推图状态后退出`);
  try {
    await pushSessionManager.checkpoint();
  } finally {
    process.exit(0);
  }
}
process.once("SIGTERM", () => {
  void shutdownPushCheckpoint("SIGTERM");
});
process.once("SIGINT", () => {
  void shutdownPushCheckpoint("SIGINT");
});

init()
  .then(() => {
    app.listen(PORT, () => {
      addLog("INFO", "server", `监听端口 ${PORT}`);
    });
  })
  .catch((error) => {
    console.error("服务器启动失败:", error);
    process.exitCode = 1;
  });
