// The interview timer as pure functions. The server owns the state; clients get
// { timer, serverNow } and work out the remaining time against their clock offset.

export const WARNING_MS = 5 * 60_000;
export const MAX_DURATION_MS = 4 * 60 * 60_000;

/** @typedef {{ durationMs: number, elapsedMs: number, startedAt: number | null }} Timer */

export const createTimer = (durationMs) => ({ durationMs: Math.min(durationMs, MAX_DURATION_MS), elapsedMs: 0, startedAt: null });

export const isRunning = (t) => t.startedAt != null;

export function elapsed(t, now) {
  const running = t.startedAt != null ? Math.max(0, now - t.startedAt) : 0;
  return Math.min(t.durationMs, t.elapsedMs + running);
}

export const remaining = (t, now) => Math.max(0, t.durationMs - elapsed(t, now));

export function start(t, now) {
  if (isRunning(t) || remaining(t, now) <= 0) return t;
  return { ...t, startedAt: now };
}

export function pause(t, now) {
  if (!isRunning(t)) return t;
  return { ...t, elapsedMs: elapsed(t, now), startedAt: null };
}

export function extend(t, ms) {
  return { ...t, durationMs: Math.min(MAX_DURATION_MS, t.durationMs + ms) };
}

/** "idle" (never started), "running", "paused", "warning" (running, 5 minutes or less) or "over". */
export function phase(t, now) {
  const left = remaining(t, now);
  if (left <= 0) return 'over';
  if (!isRunning(t)) return t.elapsedMs > 0 ? 'paused' : 'idle';
  return left <= WARNING_MS ? 'warning' : 'running';
}

/** mm:ss, or h:mm:ss past an hour. */
export function formatClock(ms) {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
