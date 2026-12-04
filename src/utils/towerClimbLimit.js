export const DEFAULT_WEIRD_TOWER_MAX_CLIMB = 400;
export const MAX_WEIRD_TOWER_MAX_CLIMB = 400;
const LEGACY_WEIRD_TOWER_MAX_CLIMB = 100;

export function normalizeWeirdTowerMaxClimb(
  value,
  fallback = DEFAULT_WEIRD_TOWER_MAX_CLIMB,
) {
  const raw =
    typeof value === "string" ? value.replace(/,/g, "").trim() : value;
  const numericValue = Number(raw);

  if (!Number.isFinite(numericValue)) {
    return fallback;
  }

  const integerValue = Math.trunc(numericValue);

  if (integerValue <= 0) {
    return fallback;
  }

  const climb = Math.min(integerValue, MAX_WEIRD_TOWER_MAX_CLIMB);
  return climb === LEGACY_WEIRD_TOWER_MAX_CLIMB
    ? MAX_WEIRD_TOWER_MAX_CLIMB
    : climb;
}
