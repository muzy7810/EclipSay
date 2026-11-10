/** Random keys belong to a logical operation, not the submitted body. A user
 * can explicitly start a new assessment while retries retain the original key. */
export function paidOperationKey(scope: string, renew = false): string {
  const storageKey = `eclipsay:paid-operation:${scope}`;
  if (typeof window !== "undefined" && !renew) {
    try {
      const saved = window.sessionStorage.getItem(storageKey);
      if (saved && /^[0-9a-f-]{36}$/.test(saved)) return saved;
    } catch { /* Memory/local storage availability does not gate training. */ }
  }
  const key = crypto.randomUUID();
  if (typeof window !== "undefined") {
    try { window.sessionStorage.setItem(storageKey, key); } catch { /* Keep the in-flight key even without storage. */ }
  }
  return key;
}
