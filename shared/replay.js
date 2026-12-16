// Rebuilding the editor at any moment from the stored Yjs updates.
import * as Y from 'yjs';

export const TEXT_FIELD = 'code';

/**
 * Apply updates in stored order and keep a frame whenever the text changes.
 * @param {{ ts: number, data: Uint8Array, author?: string }[]} updates
 * @returns {{ ts: number, text: string, author: string | null }[]}
 */
export function buildFrames(updates) {
  const doc = new Y.Doc();
  const text = doc.getText(TEXT_FIELD);
  const frames = [];
  let previous = null;
  for (const u of updates) {
    Y.applyUpdate(doc, u.data);
    const now = text.toString();
    if (now !== previous) {
      frames.push({ ts: u.ts, text: now, author: u.author ?? null });
      previous = now;
    }
  }
  doc.destroy();
  return frames;
}

/** Index of the last frame at or before `ts` (-1 when `ts` is before the first frame). */
export function frameIndexAt(frames, ts) {
  let lo = 0;
  let hi = frames.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].ts <= ts) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

export const textAt = (frames, ts) => {
  const i = frameIndexAt(frames, ts);
  return i < 0 ? '' : frames[i].text;
};

/** Rebuild the text at `ts` straight from updates, without frames. */
export function reconstructAt(updates, ts) {
  const doc = new Y.Doc();
  for (const u of updates) if (u.ts <= ts) Y.applyUpdate(doc, u.data);
  const out = doc.getText(TEXT_FIELD).toString();
  doc.destroy();
  return out;
}

/** The changed span of `after` compared with `before` (common prefix and suffix trimmed). */
export function changedRange(before, after) {
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before[start] === after[start]) start++;
  let endA = after.length;
  let endB = before.length;
  while (endA > start && endB > start && after[endA - 1] === before[endB - 1]) {
    endA--;
    endB--;
  }
  return { from: start, to: endA, removed: endB - start };
}

export const toBase64 = (bytes) => {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};

export const fromBase64 = (b64) => {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};
