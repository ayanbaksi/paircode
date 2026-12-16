// A small sliding-window limiter, keyed by anything (an IP, a socket id).

export function createLimiter({ windowMs, max }) {
  const hits = new Map();
  let lastSweep = Date.now();
  return {
    /** Records a hit and returns true if it is allowed. */
    take(key, now = Date.now()) {
      if (now - lastSweep > windowMs * 4) {
        for (const [k, list] of hits) if (!list.length || now - list[list.length - 1] > windowMs) hits.delete(k);
        lastSweep = now;
      }
      const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (list.length >= max) {
        hits.set(key, list);
        return false;
      }
      list.push(now);
      hits.set(key, list);
      return true;
    },
    reset() {
      hits.clear();
    },
  };
}
