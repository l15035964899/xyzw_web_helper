const SENSITIVE_KEYS = new Set(
  [
    "token",
    "tokenId",
    "tokenName",
    "roleToken",
    "accessToken",
    "refreshToken",
    "idToken",
    "authorization",
    "cookie",
    "apiKey",
    "api_key",
    "sessId",
    "sessionId",
    "connId",
    "password",
  ].map((key) => key.toLowerCase()),
);

/** Recursively clone JSON-like data while stripping credentials and session identifiers. */
export function sanitizeLineupLogValue(value, seen = new WeakSet()) {
  if (value == null) return value;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return value.toString();
  if (typeof value !== "object") return undefined;
  if (value instanceof Date) return value.toISOString();
  if (seen.has(value)) return "[Circular]";
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeLineupLogValue(item, seen));
    }
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) continue;
      const clean = sanitizeLineupLogValue(item, seen);
      if (clean !== undefined) result[key] = clean;
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

function statsFor(values) {
  if (!values.length) return null;
  return {
    count: values.length,
    minMs: Math.min(...values),
    avgMs: Math.round(
      values.reduce((sum, value) => sum + value, 0) / values.length,
    ),
    maxMs: Math.max(...values),
  };
}

export function summarizeLineupRun(run) {
  const actions = Array.isArray(run?.actions) ? run.actions : [];
  const stageCounts = {};
  for (const action of actions) {
    const stage = String(action?.stage || "unknown");
    stageCounts[stage] = (stageCounts[stage] || 0) + 1;
  }
  const successfulActions = actions.filter(
    (action) => action?.ok && action?.sentAt,
  );
  const starts = successfulActions
    .map((action) => Date.parse(action.sentAt))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const gaps = [];
  for (let index = 1; index < starts.length; index += 1) {
    gaps.push(starts[index] - starts[index - 1]);
  }
  const attempts = actions.flatMap((action) =>
    Array.isArray(action?.attempts) ? action.attempts : [],
  );
  const rateLimitAttempts = attempts.filter(
    (attempt) =>
      attempt?.rateLimited ||
      /200400|400312|400340|12400000|操作太快|操作过于频繁/.test(
        String(attempt?.error || ""),
      ),
  ).length;
  const createdAtMs = Date.parse(run?.createdAt || "");
  const updatedAtMs = Date.parse(run?.updatedAt || "");
  return {
    runId: run?.id || null,
    roleId: run?.roleId || null,
    targetName: run?.targetName || null,
    status: run?.status || null,
    phase: run?.phase || null,
    error: run?.error || null,
    actionCount: actions.length,
    stageCounts,
    totalAttempts: attempts.length,
    recoveredActions: actions.filter((action) => action?.recovered).length,
    rateLimitAttempts,
    mismatchCount:
      run?.failedVerification?.mismatches?.length ??
      run?.finalVerification?.mismatches?.length ??
      null,
    rollbackOk: run?.rollback?.ok ?? null,
    elapsedMs:
      Number.isFinite(createdAtMs) && Number.isFinite(updatedAtMs)
        ? Math.max(0, updatedAtMs - createdAtMs)
        : null,
    commandGaps: statsFor(gaps),
  };
}

function browserEnvironment() {
  if (typeof navigator === "undefined") return {};
  let timezone = "";
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    timezone = "";
  }
  return {
    userAgent: navigator.userAgent,
    language: navigator.language,
    timezone,
    locationHost: typeof location === "undefined" ? "" : location.host,
  };
}

export function buildLineupLogExport(run, diagnostics = {}) {
  const safeRun = sanitizeLineupLogValue(run || {});
  const payload = {
    format: "xyzw-lineup-log",
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    environment: {
      ...browserEnvironment(),
      ...(diagnostics.environment || {}),
    },
    executorConfig: sanitizeLineupLogValue(diagnostics.executor || {}),
    summary: summarizeLineupRun(run || {}),
    run: safeRun,
  };
  if (diagnostics.target) {
    payload.targetPreset = sanitizeLineupLogValue(diagnostics.target);
  }
  if (diagnostics.error && !payload.summary.error) {
    payload.summary.error = String(diagnostics.error);
  }
  return payload;
}

export function downloadLineupLog(run, diagnostics = {}) {
  const payload = buildLineupLogExport(run, diagnostics);
  if (typeof document === "undefined" || typeof Blob === "undefined") {
    return payload;
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const stamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .replace("Z", "");
  link.href = url;
  link.download = `xyzw-lineup-log-${payload.summary.roleId || "role"}-${payload.summary.runId || "run"}-${stamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return payload;
}
