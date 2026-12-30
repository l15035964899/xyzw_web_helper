import { requestBatchServer } from "./batchSchedules";

export function previewLineupAlignment(payload) {
  return requestBatchServer("/api/lineup/preview", {
    method: "POST",
    body: payload,
    timeoutMs: 120_000,
  });
}

export function executeLineupAlignment(payload) {
  return requestBatchServer("/api/lineup/runs", {
    method: "POST",
    body: {
      ...payload,
      plan_hash: payload.planHash || payload.plan_hash,
      confirm: true,
    },
    timeoutMs: 600_000,
  });
}

export function listLineupRuns() {
  return requestBatchServer("/api/lineup/runs");
}

export function getLineupRun(id) {
  return requestBatchServer(`/api/lineup/runs/${encodeURIComponent(id)}`);
}

export function recoverLineupRun(id) {
  return requestBatchServer(
    `/api/lineup/runs/${encodeURIComponent(id)}/recover`,
    {
      method: "POST",
      body: {},
      timeoutMs: 600_000,
    },
  );
}
