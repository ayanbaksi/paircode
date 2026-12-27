// The shared whiteboard. Shapes live in a Yjs map on the same document as the code, keyed by
// id, so they sync, survive reconnects and replay the same way the code does. Everything
// read from the map goes through cleanShape, because any client can write to it.
import * as Y from 'yjs';

export const BOARD_FIELD = 'board';
export const BOARD_W = 1200;
export const BOARD_H = 700;
export const SHAPE_TYPES = ['box', 'store', 'text', 'arrow', 'pen'];
const MAX_SHAPES = 400;
const MAX_POINTS = 600;

const num = (v, lo, hi, fallback = 0) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const x = (v) => num(v, -200, BOARD_W + 200);
const y = (v) => num(v, -200, BOARD_H + 200);

/** A safe copy of a stored shape, or null when it can't be drawn. */
export function cleanShape(id, s) {
  if (!s || typeof s !== 'object' || !SHAPE_TYPES.includes(s.type)) return null;
  const base = { id, type: s.type, seat: s.seat === 'interviewer' ? 'interviewer' : 'candidate', at: num(s.at, 0, Number.MAX_SAFE_INTEGER) };
  if (s.type === 'arrow') return { ...base, x1: x(s.x1), y1: y(s.y1), x2: x(s.x2), y2: y(s.y2), from: typeof s.from === 'string' ? s.from : null, to: typeof s.to === 'string' ? s.to : null };
  if (s.type === 'pen') {
    const points = Array.isArray(s.points) ? s.points.slice(0, MAX_POINTS).filter((p) => Array.isArray(p) && p.length === 2).map(([a, b]) => [x(a), y(b)]) : [];
    return points.length > 1 ? { ...base, points } : null;
  }
  return { ...base, x: x(s.x), y: y(s.y), w: num(s.w, 4, BOARD_W, 160), h: num(s.h, 4, BOARD_H, 70), text: String(s.text ?? '').slice(0, 120) };
}

/** Drawable shapes, oldest first so newer ones sit on top. */
export function readBoard(map) {
  const out = [];
  for (const [id, s] of map.entries()) {
    const c = cleanShape(id, s);
    if (c) out.push(c);
  }
  return out.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).slice(0, MAX_SHAPES);
}

const centre = (s) => [s.x + s.w / 2, s.y + s.h / 2];

/** Where the line from the shape's centre towards (px, py) crosses its edge. */
export function edgePoint(s, px, py, gap = 6) {
  const [cx, cy] = centre(s);
  const dx = px - cx;
  const dy = py - cy;
  if (!dx && !dy) return [cx, cy];
  const k = Math.min((s.w / 2 + gap) / Math.abs(dx || 1e-9), (s.h / 2 + gap) / Math.abs(dy || 1e-9));
  return k >= 1 ? [cx, cy] : [cx + dx * k, cy + dy * k];
}

/** An arrow's two ends, following any shapes it is attached to. */
export function arrowEnds(a, byId) {
  const from = byId.get(a.from);
  const to = byId.get(a.to);
  const start = from ? centre(from) : [a.x1, a.y1];
  const end = to ? centre(to) : [a.x2, a.y2];
  const p = from ? edgePoint(from, ...end) : start;
  const q = to ? edgePoint(to, ...start) : end;
  return { x1: p[0], y1: p[1], x2: q[0], y2: q[1] };
}

/** The topmost box, store or text at a point. */
export function shapeAt(shapes, px, py, pad = 6) {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i];
    if (s.w && px >= s.x - pad && px <= s.x + s.w + pad && py >= s.y - pad && py <= s.y + s.h + pad) return s;
  }
  return null;
}

/** A small system diagram to start a design conversation from. */
export function starterDiagram(prefix, seat, at) {
  const node = (key, type, px, py, text) => [`${prefix}-${key}`, { type, seat, at, x: px, y: py, w: 170, h: 74, text }];
  const link = (a, b) => [`${prefix}-${a}-${b}`, { type: 'arrow', seat, at: at + 1, x1: 0, y1: 0, x2: 0, y2: 0, from: `${prefix}-${a}`, to: `${prefix}-${b}` }];
  return [
    node('browser', 'box', 60, 290, 'Browser'),
    node('api', 'box', 370, 290, 'API'),
    node('cache', 'store', 700, 110, 'Cache'),
    node('db', 'store', 700, 290, 'Database'),
    node('queue', 'box', 700, 470, 'Queue'),
    node('worker', 'box', 980, 470, 'Worker'),
    link('browser', 'api'),
    link('api', 'cache'),
    link('api', 'db'),
    link('api', 'queue'),
    link('queue', 'worker'),
  ];
}

/** The board after every update that changed it: [{ ts, author, shapes }]. */
export function boardFrames(updates) {
  const doc = new Y.Doc();
  const map = doc.getMap(BOARD_FIELD);
  let changed = false;
  map.observe(() => (changed = true));
  const frames = [];
  for (const u of updates) {
    changed = false;
    Y.applyUpdate(doc, u.data);
    if (changed) frames.push({ ts: u.ts, author: u.author ?? null, shapes: readBoard(map) });
  }
  doc.destroy();
  return frames;
}
