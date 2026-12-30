import process from "node:process";
import { createClient } from "@supabase/supabase-js";
import { normalizeBatchSettings } from "./batchSettings.js";
import { createLocalStore } from "./localStore.js";

function throwIfError(error) {
  if (error) throw new Error(error.message);
}

function createSupabaseStore(url, key) {
  if (!url || !key) {
    throw new Error("SUPABASE_URL and SUPABASE_KEY are required");
  }
  const supabase = createClient(url, key);
  let batchSettings = normalizeBatchSettings();
  let batchSettingsInitialized = false;
  const nightmareRunStates = {};
  const pushingRunStates = {};
  const lineupRuns = {};
  let weeklyActivityConfig = null;
  let weeklyActivityState = null;
  const studyRetryStates = {};
  const studyUnmatchedQuestions = {};

  async function listTokens({ enabledOnly = false } = {}) {
    let query = supabase.from("tokens").select("*").order("created_at");
    if (enabledOnly) query = query.eq("enabled", true);
    const { data, error } = await query;
    throwIfError(error);
    return data || [];
  }

  async function createToken(input) {
    const { data, error } = await supabase
      .from("tokens")
      .insert(input)
      .select()
      .single();
    throwIfError(error);
    return data;
  }

  async function updateToken(id, patch) {
    const { data, error } = await supabase
      .from("tokens")
      .update(patch)
      .eq("id", id)
      .select()
      .maybeSingle();
    throwIfError(error);
    return data;
  }

  async function deleteToken(id) {
    const { error } = await supabase.from("tokens").delete().eq("id", id);
    throwIfError(error);
    return true;
  }

  async function listTasks({ enabledOnly = false } = {}) {
    let query = supabase.from("cron_tasks").select("*").order("created_at");
    if (enabledOnly) query = query.eq("enabled", true);
    const { data, error } = await query;
    throwIfError(error);
    return data || [];
  }

  async function getTask(id) {
    const { data, error } = await supabase
      .from("cron_tasks")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    throwIfError(error);
    return data;
  }

  async function createTask(input) {
    const { data, error } = await supabase
      .from("cron_tasks")
      .insert(input)
      .select()
      .single();
    throwIfError(error);
    return data;
  }

  async function updateTask(id, patch) {
    const { data, error } = await supabase
      .from("cron_tasks")
      .update(patch)
      .eq("id", id)
      .select()
      .maybeSingle();
    throwIfError(error);
    return data;
  }

  async function markTaskRun(id, at = new Date().toISOString()) {
    return updateTask(id, { last_run_at: at });
  }

  async function deleteTask(id) {
    const { error } = await supabase.from("cron_tasks").delete().eq("id", id);
    throwIfError(error);
    return true;
  }

  async function appendTaskLog(input) {
    const { data, error } = await supabase
      .from("task_logs")
      .insert(input)
      .select()
      .single();
    throwIfError(error);
    return data;
  }

  async function appendTaskLogs(inputs = []) {
    if (inputs.length === 0) return [];
    const { data, error } = await supabase
      .from("task_logs")
      .insert(inputs)
      .select();
    throwIfError(error);
    return data || [];
  }

  async function listTaskLogs(
    limit = 100,
    { status = null, taskId = null, runId = null } = {},
  ) {
    let query = supabase
      .from("task_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (status) query = query.eq("status", status);
    if (taskId) query = query.eq("task_id", taskId);
    if (runId) query = query.eq("run_id", runId);
    const { data, error } = await query;
    throwIfError(error);
    return data || [];
  }

  async function deleteTaskLogsBefore(cutoff) {
    const { error } = await supabase
      .from("task_logs")
      .delete()
      .lt("created_at", new Date(cutoff).toISOString());
    throwIfError(error);
    return 0;
  }

  async function getBatchSettings() {
    return normalizeBatchSettings(batchSettings);
  }

  async function hasBatchSettings() {
    return batchSettingsInitialized;
  }

  async function updateBatchSettings(patch = {}) {
    batchSettings = normalizeBatchSettings({
      ...batchSettings,
      ...(patch && typeof patch === "object" ? patch : {}),
    });
    batchSettingsInitialized = true;
    return batchSettings;
  }

  async function listNightmareRunStates() {
    return { ...nightmareRunStates };
  }

  async function getNightmareRunState(id) {
    return nightmareRunStates[String(id)] || null;
  }

  async function saveNightmareRunState(state = {}) {
    const id = String(state.taskId || state.teamId || state.id || "");
    if (!id) throw new Error("十殿运行状态缺少 taskId/teamId");
    nightmareRunStates[id] = { ...state, id };
    return nightmareRunStates[id];
  }

  async function deleteNightmareRunState(id) {
    if (!Object.hasOwn(nightmareRunStates, String(id))) return false;
    delete nightmareRunStates[String(id)];
    return true;
  }

  async function listPushingRunStates() {
    return { ...pushingRunStates };
  }

  async function getPushingRunState(id) {
    return pushingRunStates[String(id)] || null;
  }

  async function savePushingRunState(state = {}) {
    const id = String(state.runId || state.id || "");
    if (!id) throw new Error("推图运行状态缺少 runId");
    pushingRunStates[id] = { ...state, runId: id };
    return pushingRunStates[id];
  }

  async function deletePushingRunState(id) {
    if (!Object.hasOwn(pushingRunStates, String(id))) return false;
    delete pushingRunStates[String(id)];
    return true;
  }

  async function listLineupRuns() {
    return { ...lineupRuns };
  }

  async function getLineupRun(id) {
    return lineupRuns[String(id)] || null;
  }

  async function saveLineupRun(run = {}) {
    const id = String(run.id || run.operationId || "");
    if (!id) throw new Error("阵容运行记录缺少 id");
    lineupRuns[id] = {
      ...run,
      id,
      updatedAt: run.updatedAt || new Date().toISOString(),
    };
    return { ...lineupRuns[id] };
  }

  async function deleteLineupRun(id) {
    if (!Object.hasOwn(lineupRuns, String(id))) return false;
    delete lineupRuns[String(id)];
    return true;
  }

  async function getWeeklyActivityConfig() {
    return weeklyActivityConfig ? { ...weeklyActivityConfig } : null;
  }

  async function saveWeeklyActivityConfig(config = {}) {
    weeklyActivityConfig = {
      ...config,
    };
    return { ...weeklyActivityConfig };
  }

  async function getWeeklyActivityState() {
    return weeklyActivityState ? { ...weeklyActivityState } : null;
  }

  async function saveWeeklyActivityState(state = {}) {
    weeklyActivityState = {
      ...state,
      updatedAt: state.updatedAt || new Date().toISOString(),
    };
    return { ...weeklyActivityState };
  }

  async function listStudyRetryStates() {
    return { ...studyRetryStates };
  }

  async function getStudyRetryState(tokenId) {
    return studyRetryStates[String(tokenId)] || null;
  }

  async function saveStudyRetryState(state = {}) {
    const tokenId = String(state.tokenId || "");
    if (!tokenId) throw new Error("答题重试状态缺少 tokenId");
    studyRetryStates[tokenId] = {
      ...state,
      tokenId,
      updatedAt: state.updatedAt || new Date().toISOString(),
    };
    return { ...studyRetryStates[tokenId] };
  }

  async function listStudyUnmatchedQuestions() {
    return { ...studyUnmatchedQuestions };
  }

  async function getStudyUnmatchedQuestion(id) {
    return studyUnmatchedQuestions[String(id)] || null;
  }

  async function saveStudyUnmatchedQuestion(record = {}) {
    const id = String(record.id || "");
    if (!id) throw new Error("未匹配答题记录缺少 id");
    studyUnmatchedQuestions[id] = {
      ...record,
      id,
      updatedAt: record.updatedAt || new Date().toISOString(),
    };
    return { ...studyUnmatchedQuestions[id] };
  }

  return {
    kind: "supabase",
    init: async () => {},
    listTokens,
    createToken,
    updateToken,
    deleteToken,
    listTasks,
    getTask,
    createTask,
    updateTask,
    markTaskRun,
    deleteTask,
    getBatchSettings,
    hasBatchSettings,
    updateBatchSettings,
    listNightmareRunStates,
    getNightmareRunState,
    saveNightmareRunState,
    deleteNightmareRunState,
    listPushingRunStates,
    getPushingRunState,
    savePushingRunState,
    deletePushingRunState,
    listLineupRuns,
    getLineupRun,
    saveLineupRun,
    deleteLineupRun,
    getWeeklyActivityConfig,
    saveWeeklyActivityConfig,
    getWeeklyActivityState,
    saveWeeklyActivityState,
    listStudyRetryStates,
    getStudyRetryState,
    saveStudyRetryState,
    listStudyUnmatchedQuestions,
    getStudyUnmatchedQuestion,
    saveStudyUnmatchedQuestion,
    appendTaskLog,
    appendTaskLogs,
    listTaskLogs,
    deleteTaskLogsBefore,
  };
}

export function createDataStore(env = process.env) {
  const localDataDir = env.DATA_DIR || env.LOCAL_DATA_DIR;
  if (env.STORE_MODE === "local" || localDataDir) {
    return createLocalStore({ dataDir: localDataDir || "/data" });
  }
  return createSupabaseStore(env.SUPABASE_URL, env.SUPABASE_KEY);
}
