export function dateKey(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function localDate(key) {
  return new Date(`${key}T12:00:00`);
}

export function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function weekStarting(date) {
  return addDays(date, -date.getDay());
}

export function formatDate(date, options) {
  return date.toLocaleDateString(undefined, options);
}

export function humanDate(key) {
  return formatDate(localDate(key), { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

export function interval(block) {
  return `${block.startTime}–${block.endTime}`;
}

export function byStart(a, b) {
  return a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime);
}
