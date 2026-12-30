const KNOWN_STATUSES = new Set([
  "waiting",
  "running",
  "completed",
  "failed",
  "stopped",
  "pending",
  "skipped",
]);

const TERMINAL_STATUSES = new Set([
  "completed",
  "failed",
  "stopped",
  "pending",
  "skipped",
]);

/** Calculate account completion only for an active in-page batch task. */
export function calculateBatchProgress(selectedIds, statuses, isRunning) {
  if (!isRunning) return null;
  const ids = [...new Set((selectedIds || []).map(String).filter(Boolean))];
  if (ids.length === 0) return null;
  const current = ids.map((id) => statuses?.[id]);
  if (!current.some((status) => KNOWN_STATUSES.has(status))) return null;
  const finished = current.filter((status) =>
    TERMINAL_STATUSES.has(status),
  ).length;
  return Math.round((finished / ids.length) * 100);
}
