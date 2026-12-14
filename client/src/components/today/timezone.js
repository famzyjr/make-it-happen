export const FALLBACK_TIMEZONE = "UTC";

export function isValidIanaTimezone(value) {
  if (typeof value !== "string" || value.length === 0) return false;

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function resolveUserTimezone() {
  const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isValidIanaTimezone(detected) ? detected : FALLBACK_TIMEZONE;
}

export function todayDateString(timezone = resolveUserTimezone()) {
  const zone = isValidIanaTimezone(timezone) ? timezone : FALLBACK_TIMEZONE;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
