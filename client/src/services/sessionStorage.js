const LEGACY_SENSITIVE_KEYS = new Set([
  "make-it-happen-captures",
  "make-it-happen-schedule",
  "make-it-happen-tasks",
  "mih-tasks",
]);

const LEGACY_SENSITIVE_PREFIXES = [
  "make-it-happen-schedules-",
  "make-it-happen-ai-chat-",
];

export function clearLegacySensitiveStorage(storage = globalThis.localStorage) {
  if (!storage) return;

  try {
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);

      if (
        LEGACY_SENSITIVE_KEYS.has(key) ||
        LEGACY_SENSITIVE_PREFIXES.some((prefix) => key?.startsWith(prefix))
      ) {
        storage.removeItem(key);
      }
    }
  } catch {
    // Storage may be unavailable; all active consumers remain memory-only.
  }
}
