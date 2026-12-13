export function isSessionCurrent(session) {
  if (session?.isCurrent()) return true;
  session?.onCredentialMismatch?.();
  return false;
}
