export function scheduleFields(value) {
  return { ...value, title: value.title.trim(), category: value.category.trim() };
}

export function validateSchedule(value) {
  if (value.title.length < 2) return "Enter a title with at least two characters.";
  if (!value.category) return "Enter a category.";
  if (!value.date || !value.startTime || !value.endTime) return "Enter a date and both times.";
  if (value.endTime <= value.startTime) return "End time must be later than start time on the same day.";
  return "";
}
