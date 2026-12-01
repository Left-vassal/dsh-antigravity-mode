/**
 * Lightweight UI Error Boundary & Module Isolation Helper.
 * Ensures peripheral UI features (drag-and-drop, global search, settings, etc.)
 * can never crash or block the core chat/model workflow.
 */
export function createSafeGuard({ onError } = {}) {
  const recentErrors = new Map();

  function report(moduleName, err) {
    const now = Date.now();
    const key = `${moduleName}:${err?.message || err}`;
    const last = recentErrors.get(key) || 0;
    if (now - last > 3000) {
      recentErrors.set(key, now);
      try {
        console.warn(`[SafeGuard:${moduleName}]`, err);
        onError?.(moduleName, err);
      } catch {}
    }
  }

  function safeSync(moduleName, fn, fallback) {
    try {
      return fn();
    } catch (err) {
      report(moduleName, err);
      return fallback;
    }
  }

  async function safeAsync(moduleName, fn, fallback) {
    try {
      return await fn();
    } catch (err) {
      report(moduleName, err);
      return fallback;
    }
  }

  return { safeSync, safeAsync };
}
