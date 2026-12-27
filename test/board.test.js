import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { arrowEnds, BOARD_FIELD, boardFrames, cleanShape, readBoard, shapeAt, starterDiagram } from '../shared/board.js';
import { sessionInsights } from '../shared/insights.js';
import { buildFrames } from '../shared/replay.js';
import { buildFinishedSession } from '../server/demo/seed.js';
import { emit, startServer, waitFor } from './helpers.js';
import { useEngines } from './engines.js';

const MIN = 60_000;

test('shapes from the network are cleaned before they are drawn', () => {
  assert.equal(cleanShape('a', null), null);
  assert.equal(cleanShape('a', { type: 'script' }), null);
  assert.equal(cleanShape('a', { type: 'pen', points: [[1, 2]] }), null);
  const s = cleanShape('a', { type: 'box', x: 'nope', y: 1e9, w: -5, h: NaN, text: 'x'.repeat(500), seat: 'root', extra: 1 });
  assert.deepEqual([s.x, s.y, s.w, s.h, s.text.length, s.seat, 'extra' in s], [0, 900, 4, 70, 120, 'candidate', false]);
});

test('arrows stop at the edge of the shapes they join and follow them', () => {
  const a = { id: 'a', x: 0, y: 0, w: 100, h: 50 };
  const b = { id: 'b', x: 300, y: 0, w: 100, h: 50 };
  const arrow = { from: 'a', to: 'b', x1: 0, y1: 0, x2: 0, y2: 0 };
  assert.deepEqual(arrowEnds(arrow, new Map([['a', a], ['b', b]])), { x1: 106, y1: 25, x2: 294, y2: 25 });
  const lower = arrowEnds(arrow, new Map([['a', a], ['b', { ...b, y: 400 }]]));
  assert.ok(lower.y1 > 25 && lower.y2 < 400);
  assert.equal(shapeAt([a, b], 350, 20).id, 'b');
  assert.equal(shapeAt([a, b], 200, 20), null);
});

test('board frames replay the drawing and leave the code frames alone', () => {
  const doc = new Y.Doc();
  const updates = [];
  let ts = 0;
  doc.on('update', (data) => updates.push({ ts: ++ts, author: 'Ana', data }));
  doc.getText('code').insert(0, 'x');
  for (const [id, s] of starterDiagram('d', 'interviewer', 5)) doc.getMap(BOARD_FIELD).set(id, s);
  doc.getMap(BOARD_FIELD).delete('d-db');
  const frames = boardFrames(updates);
  assert.equal(buildFrames(updates).length, 1);
  assert.equal(frames.length, 12);
  assert.equal(frames[0].shapes.length, 1);
  assert.equal(frames.at(-1).shapes.length, 10);
  assert.deepEqual(frames.at(-1).shapes, readBoard(doc.getMap(BOARD_FIELD)));
});

test('insights find the start, the pauses, a paste and the first full pass', () => {
  const f = (min, text, author = 'Leo') => ({ ts: min * MIN, text, author });
  const paste = 'p'.repeat(200);
  const frames = [f(0, 'start', 'PairCode'), f(2, 'startab'), f(2.2, 'startabcd'), f(6, `startabcd${paste}`), f(6.5, `start${paste}`), f(6.6, `start${paste}!!`, 'Maya')];
  const runs = [{ ts: 7 * MIN, kind: 'run', passed: 1, total: 2 }, { ts: 8 * MIN, kind: 'run', passed: 2, total: 2 }, { ts: 9 * MIN, kind: 'submit', passed: 9, total: 9 }];
  const s = sessionInsights({ frames, runs, start: 0, end: 10 * MIN });
  assert.equal(s.firstEditAt, 2 * MIN);
  assert.equal(s.firstRunAt, 7 * MIN);
  assert.equal(s.firstPassAt, 8 * MIN);
  assert.equal(s.solvedAt, 9 * MIN);
  assert.equal(s.added, 206);
  assert.equal(s.removed, 4);
  assert.deepEqual(s.pastes, [{ ts: 6 * MIN, author: 'Leo', chars: 200 }]);
  assert.equal(s.longestPause.from, 2.2 * MIN);
  assert.equal(s.buckets.length, 10);
  assert.equal(s.buckets.reduce((a, b) => a + b.added, 0), 206);
  assert.equal(s.people[0].name, 'Leo');
  const empty = sessionInsights({ frames: [], start: 0, end: MIN });
  assert.deepEqual([empty.edits, empty.firstEditAt, empty.solvedAt, empty.rewrittenPct], [0, null, null, 0]);
});

test('the finished demo has a sketch and a readable story', () => {
  const s = buildFinishedSession(0);
  assert.ok(boardFrames(s.updates).at(-1).shapes.length >= 9);
  const i = sessionInsights({ frames: buildFrames(s.updates), runs: s.runs, start: MIN, end: s.endedAt });
  assert.ok(i.solvedAt > i.firstRunAt && i.firstRunAt > i.firstEditAt);
  assert.equal(i.pastes.length, 0);
});

for (const engine of useEngines())
  test(`drawings sync between people and are in the report [${engine.name}]`, async () => {
    const srv = await startServer({ engine });
    try {
      const room = (await srv.api('POST', '/api/rooms', { body: { mode: 'interview', interviewerName: 'Maya', problemId: 'studio-bookings', language: 'javascript', durationMinutes: 30 } })).body;
      const [a, b] = [srv.client(), srv.client()];
      await emit(a, 'room:join', { roomId: room.id, key: room.key, clientId: 'client-a' });
      const seen = new Y.Doc();
      b.on('y:update', (u) => Y.applyUpdate(seen, new Uint8Array(u)));
      const joined = await emit(b, 'room:join', { roomId: room.id, name: 'Leo', clientId: 'client-b' });
      Y.applyUpdate(seen, new Uint8Array(joined.doc));
      const mine = new Y.Doc();
      mine.getMap(BOARD_FIELD).set('one', { type: 'box', seat: 'interviewer', at: 1, x: 10, y: 10, w: 100, h: 50, text: 'API' });
      a.emit('y:update', Y.encodeStateAsUpdate(mine));
      await waitFor(() => readBoard(seen.getMap(BOARD_FIELD)).length === 1);
      assert.equal(readBoard(seen.getMap(BOARD_FIELD))[0].text, 'API');
      await srv.hub.flush();
      const report = (await srv.api('GET', `/api/rooms/${room.id}/report`, { key: room.key })).body;
      const frames = boardFrames(report.updates.map((u) => ({ ...u, data: new Uint8Array(Buffer.from(u.data, 'base64')) })));
      assert.equal(frames.at(-1).author, 'Maya');
    } finally {
      await srv.stop();
    }
  });
