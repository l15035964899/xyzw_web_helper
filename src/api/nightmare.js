import { loadServerSchedules, requestBatchServer } from "./batchSchedules";

export function saveNightmareSettings(nightmare) {
  return requestBatchServer("/api/nightmare/settings", {
    method: "PATCH",
    body: { nightmare },
  });
}

export function loadNightmareStatus() {
  return requestBatchServer("/api/nightmare/status");
}

export function loadNightmareTeamStatus(teamId, { refresh = false } = {}) {
  const query = refresh ? "?refresh=1" : "";
  return requestBatchServer(
    `/api/nightmare/teams/${encodeURIComponent(teamId)}/status${query}`,
  );
}

export function prepareNightmareTeam(teamId) {
  return requestBatchServer(
    `/api/nightmare/teams/${encodeURIComponent(teamId)}/prepare`,
    { method: "POST", body: {} },
  );
}

export function disbandNightmareTeam(teamId) {
  return requestBatchServer(
    `/api/nightmare/teams/${encodeURIComponent(teamId)}/disband`,
    { method: "POST", body: {} },
  );
}

export function startNightmareTeam(teamId) {
  return requestBatchServer(
    `/api/nightmare/teams/${encodeURIComponent(teamId)}/start`,
    { method: "POST", body: {} },
  );
}

export async function startNightmareSequence() {
  const tasks = await loadServerSchedules();
  const task = (tasks || []).find((item) =>
    (item.selectedTasks || []).includes("nightmareChallenge"),
  );
  if (!task?.id) throw new Error("未找到“自动十殿”定时任务");
  return requestBatchServer(`/api/tasks/${encodeURIComponent(task.id)}/run`, {
    method: "POST",
    body: {},
  });
}

export function startNightmareCharmPurchase(tokenIds) {
  return requestBatchServer("/api/nightmare/charm-purchase", {
    method: "POST",
    body: { token_ids: tokenIds },
  });
}

export function startNightmareStarChallenge(tokenIds) {
  return requestBatchServer("/api/nightmare/star-challenge", {
    method: "POST",
    body: { token_ids: tokenIds },
  });
}

export function startNightmareLottery(tokenIds) {
  return requestBatchServer("/api/nightmare/lottery", {
    method: "POST",
    body: { token_ids: tokenIds },
  });
}

export function startNightmareStarLottery(tokenIds) {
  return requestBatchServer("/api/nightmare/star-lottery", {
    method: "POST",
    body: { token_ids: tokenIds },
  });
}
