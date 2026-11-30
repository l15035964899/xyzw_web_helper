const XOR_A = 2118920861;
const XOR_B = 797788954;
const XOR_C = 1513922175;

function readStatisticsValue(statistics, key) {
  if (!statistics) return undefined;
  try {
    if (typeof statistics.get === "function") return statistics.get(key);
    if (Object.hasOwn(statistics, key)) return statistics[key];
  } catch {
    return undefined;
  }
  return undefined;
}

export function generateRandomSeed(lastLoginTime) {
  if (lastLoginTime === undefined || lastLoginTime === null) return 0;
  const numericTime = Number(lastLoginTime);
  if (!Number.isFinite(numericTime)) return 0;

  let seed = numericTime | 0;
  seed ^= XOR_A;
  seed = ((seed << 16) | (seed >>> 16)) >>> 0;
  seed ^= XOR_B;
  seed ^= XOR_C;
  return seed >>> 0;
}

export function extractLastLoginTimestamp(payload) {
  if (!payload) return null;
  const candidateSources = [
    payload?.role?.statistics,
    payload?.statistics,
    payload?.role?.statisticsTime,
    payload?.statisticsTime,
  ];
  const candidateKeys = ["last:login:time", "lastLoginTime", "last_login_time"];

  for (const statistics of candidateSources) {
    if (!statistics) continue;
    for (const key of candidateKeys) {
      const value = readStatisticsValue(statistics, key);
      if (value === undefined || value === null) continue;
      const numeric = Number(value);
      if (Number.isFinite(numeric) && numeric > 0) return numeric;
    }
  }
  return null;
}
