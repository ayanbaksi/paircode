// What the edit history says about how someone worked. Facts only: when they started, how
// they moved, where they stopped. No score; reading meaning into it is the interviewer's job.
import { changedRange } from './replay.js';

const MIN = 60_000;
export const PAUSE_MS = 60_000; // a gap this long counts as a pause
export const PASTE_CHARS = 80; // this many characters in one edit is not typing

/**
 * @param frames buildFrames() output: { ts, text, author }
 * @param runs   test runs: { ts, kind, passed, total }
 */
export function sessionInsights({ frames, runs = [], start, end, bucketMs = MIN }) {
  const mine = [];
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    if (!f.author || f.author === 'PairCode') continue; // starter code and problem switches
    const c = changedRange(frames[i - 1].text, f.text);
    mine.push({ ts: f.ts, author: f.author, added: c.to - c.from, removed: c.removed });
  }
  const n = Math.max(1, Math.ceil((end - start) / bucketMs));
  const buckets = Array.from({ length: n }, (_, i) => ({ from: start + i * bucketMs, added: 0, removed: 0 }));
  const people = new Map();
  let added = 0;
  let removed = 0;
  for (const e of mine) {
    const b = buckets[Math.min(n - 1, Math.max(0, Math.floor((e.ts - start) / bucketMs)))];
    b.added += e.added;
    b.removed += e.removed;
    added += e.added;
    removed += e.removed;
    people.set(e.author, (people.get(e.author) ?? 0) + e.added);
  }
  // Pauses inside the session, from the start to the last edit or run.
  const moments = [start, ...mine.map((e) => e.ts), ...runs.map((r) => r.ts)].sort((a, b) => a - b);
  const pauses = [];
  for (let i = 1; i < moments.length; i++) if (moments[i] - moments[i - 1] >= PAUSE_MS) pauses.push({ from: moments[i - 1], to: moments[i], ms: moments[i] - moments[i - 1] });
  const sorted = [...runs].sort((a, b) => a.ts - b.ts);
  const firstRun = sorted[0] ?? null;
  const firstPass = sorted.find((r) => r.total > 0 && r.passed === r.total) ?? null;
  const solved = sorted.find((r) => r.kind === 'submit' && r.total > 0 && r.passed === r.total) ?? null;
  return {
    buckets,
    edits: mine.length,
    added,
    removed,
    rewrittenPct: added ? Math.min(100, Math.round((removed / added) * 100)) : 0,
    firstEditAt: mine[0]?.ts ?? null,
    firstRunAt: firstRun?.ts ?? null,
    firstPassAt: firstPass?.ts ?? null,
    solvedAt: solved?.ts ?? null,
    runs: runs.length,
    longestPause: pauses.reduce((a, p) => (!a || p.ms > a.ms ? p : a), null),
    pauses,
    pastes: mine.filter((e) => e.added >= PASTE_CHARS).map((e) => ({ ts: e.ts, author: e.author, chars: e.added })),
    people: [...people].map(([name, chars]) => ({ name, chars, share: added ? chars / added : 0 })).sort((a, b) => b.chars - a.chars),
  };
}
