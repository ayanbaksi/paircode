// A tiny recorder that turns scripted typing into timestamped Yjs updates, the same
// shape the live server stores. Used to seed the finished demo session and in tests.
import * as Y from 'yjs';
import { TEXT_FIELD } from '../../shared/replay.js';

/** Small deterministic PRNG so the seeded demo is the same on every boot. */
export function prng(seed = 7) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export function createRecorder(t0, { seed = 7 } = {}) {
  const doc = new Y.Doc();
  const text = doc.getText(TEXT_FIELD);
  const updates = [];
  const rand = prng(seed);
  let ts = t0;
  let author = 'PairCode';
  doc.on('update', (data) => updates.push({ ts, author, data }));

  const rec = {
    doc,
    text,
    updates,
    get ts() {
      return ts;
    },
    at(offsetMs) {
      ts = Math.max(ts, t0 + offsetMs);
      return rec;
    },
    wait(ms) {
      ts += ms;
      return rec;
    },
    as(name) {
      author = name;
      return rec;
    },
    get code() {
      return text.toString();
    },
    /** Type `str` at `pos` a word at a time, about `cps` characters a second. */
    /** Paste a block in one edit, like the starter code a room opens with. */
    insert(pos, str) {
      text.insert(pos, str);
      return pos + str.length;
    },
    type(pos, str, cps = 5) {
      const chunks = str.match(/\s+|[^\s]+/g) ?? [];
      let p = pos;
      for (const chunk of chunks) {
        text.insert(p, chunk);
        p += chunk.length;
        ts += Math.round((chunk.length / cps) * 1000 * (0.6 + rand() * 0.8));
      }
      return p;
    },
    /** Select `find` and type over it. */
    replace(find, replacement, cps = 5) {
      const idx = text.toString().indexOf(find);
      if (idx < 0) throw new Error(`demo script: "${find}" not found`);
      text.delete(idx, find.length);
      ts += 600;
      return rec.type(idx, replacement, cps);
    },
    insertAfter(anchor, str, cps = 5) {
      const idx = text.toString().indexOf(anchor);
      if (idx < 0) throw new Error(`demo script: "${anchor}" not found`);
      return rec.type(idx + anchor.length, str, cps);
    },
  };
  return rec;
}
