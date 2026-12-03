function timestamp(value) {
  const time = new Date(value || 0).getTime();
  return Number.isFinite(time) ? time : 0;
}

function normalizedStatus(entry) {
  const value = String(entry?.level || entry?.status || "info").toLowerCase();
  if (value === "warning") return "warn";
  return value;
}

/**
 * Select the newest task run from newest-first server log entries.
 * Legacy logs without a run id fall back to the latest 200 task entries.
 */
export function selectLastTaskRunLogs(entries = []) {
  const ordered = (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && typeof entry === "object")
    .sort(
      (left, right) => timestamp(right.created_at) - timestamp(left.created_at),
    );
  const latestRunId =
    ordered.map((entry) => String(entry.run_id || "").trim()).find(Boolean) ||
    null;
  const selected = latestRunId
    ? ordered.filter(
        (entry) => String(entry.run_id || "").trim() === latestRunId,
      )
    : ordered.slice(0, 200);
  const logs = selected.reverse();
  const counts = { error: 0, warning: 0, success: 0, info: 0 };
  for (const entry of logs) {
    const status = normalizedStatus(entry);
    if (status === "warn") counts.warning += 1;
    else if (Object.hasOwn(counts, status)) counts[status] += 1;
    else counts.info += 1;
  }

  return {
    runId: latestRunId,
    logs,
    startedAt: logs[0]?.created_at || null,
    finishedAt: logs.at(-1)?.created_at || null,
    counts,
  };
}
