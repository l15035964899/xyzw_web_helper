export const LOG_TYPE_FILTER_OPTIONS = ["all", "info", "warn", "error"].map(
  (value) => ({ label: value, value }),
);

export function normalizeLogType(value) {
  switch (String(value || "").toLowerCase()) {
    case "error":
      return "error";
    case "warn":
    case "warning":
      return "warn";
    case "success":
    case "info":
    default:
      return "info";
  }
}

export function matchesLogType(value, selectedType = "all") {
  const selected = String(selectedType || "all").toLowerCase();
  if (selected === "all") return true;
  return normalizeLogType(value) === normalizeLogType(selected);
}
