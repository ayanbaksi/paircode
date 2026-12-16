import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { buildFrames, changedRange, fromBase64, reconstructAt, textAt, toBase64, TEXT_FIELD } from '../shared/replay.js';
import { buildFinishedSession } from '../server/demo/seed.js';
import { runJsCases } from '../shared/jsharness.js';

test('frames rebuild the text at any moment from timestamped updates', () => {
  const doc = new Y.Doc();
  const text = doc.getText(TEXT_FIELD);
  const updates = [];
  let ts = 0;
  doc.on('update', (data) => updates.push({ ts, data }));
  ts = 100;
  text.insert(0, 'function f() {}');
  ts = 200;
  text.insert(14, ' return 1; ');
  ts = 300;
  text.delete(0, 9);
  const frames = buildFrames(updates);
  assert.deepEqual(frames.map((f) => f.ts), [100, 200, 300]);
  assert.equal(textAt(frames, 50), '');
  assert.equal(textAt(frames, 150), 'function f() {}');
  assert.equal(textAt(frames, 250), 'function f() { return 1; }');
  assert.equal(textAt(frames, 9999), 'f() { return 1; }');
  assert.equal(reconstructAt(updates, 250), 'function f() { return 1; }');
});

test('replay of two people editing concurrently ends at the converged document', () => {
  const a = new Y.Doc();
  const b = new Y.Doc();
  const log = [];
  let ts = 0;
  // The server stores updates in the order it applies them.
  const server = new Y.Doc();
  server.on('update', (data) => log.push({ ts: ++ts, data }));
  a.getText(TEXT_FIELD).insert(0, 'hello');
  Y.applyUpdate(server, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(server));
  // Both type at the same time without seeing each other.
  a.getText(TEXT_FIELD).insert(5, ' world');
  b.getText(TEXT_FIELD).insert(0, '> ');
  Y.applyUpdate(server, Y.encodeStateAsUpdate(b, Y.encodeStateVector(server)));
  Y.applyUpdate(server, Y.encodeStateAsUpdate(a, Y.encodeStateVector(server)));
  const final = server.getText(TEXT_FIELD).toString();
  assert.equal(final, '> hello world');
  assert.equal(reconstructAt(log, Infinity), final);
  assert.equal(buildFrames(log).at(-1).text, final);
});

test('changedRange finds the edited span', () => {
  assert.deepEqual(changedRange('abcdef', 'abXYef'), { from: 2, to: 4, removed: 2 });
  assert.deepEqual(changedRange('abc', 'abc'), { from: 3, to: 3, removed: 0 });
  assert.deepEqual(changedRange('', 'new'), { from: 0, to: 3, removed: 0 });
});

test('base64 round trip for stored updates', () => {
  const bytes = new Uint8Array([0, 1, 254, 255, 128]);
  assert.deepEqual([...fromBase64(toBase64(bytes))], [...bytes]);
});

test('the seeded demo replay passes through the buggy versions to a correct final answer', () => {
  const s = buildFinishedSession(1_000_000);
  const frames = buildFrames(s.updates);
  assert.ok(frames.length > 50, 'enough frames for a smooth replay');
  assert.equal(frames.at(-1).text, s.code);
  // At the first run the code had the touching-bookings bug.
  const first = s.runs[0];
  assert.equal(textAt(frames, first.ts), first.code);
  assert.match(first.code, /sorted\[i\]\[0\] < last\[1\]/);
  assert.equal(first.passed, 1);
  const finalRun = runJsCases(s.code, 'mergeBookings', [...s.problem.samples, ...s.problem.hidden]);
  assert.ok(finalRun.results.every((r, i) => JSON.stringify(r.output) === JSON.stringify([...s.problem.samples, ...s.problem.hidden][i].expected)));
  assert.equal(s.runs.at(-1).passed, s.runs.at(-1).total);
});
