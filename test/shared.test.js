import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../shared/timer.js';
import { encodeValue, formatCall, formatValue, judgeOutput, valuesEqual } from '../shared/judge.js';
import { runJsCases } from '../shared/jsharness.js';

test('timer counts down only while running', () => {
  let t = T.createTimer(10 * 60_000);
  assert.equal(T.phase(t, 0), 'idle');
  t = T.start(t, 1000);
  assert.equal(T.remaining(t, 61_000), 9 * 60_000);
  t = T.pause(t, 61_000);
  assert.equal(T.phase(t, 61_000), 'paused');
  assert.equal(T.remaining(t, 999_999), 9 * 60_000, 'paused time does not move');
  t = T.start(t, 100_000);
  assert.equal(T.remaining(t, 160_000), 8 * 60_000);
});

test('timer warns in the last five minutes, stops at zero and can be extended', () => {
  let t = T.start(T.createTimer(6 * 60_000), 0);
  assert.equal(T.phase(t, 30_000), 'running');
  assert.equal(T.phase(t, 61_000), 'warning');
  assert.equal(T.remaining(t, 10 * 60_000), 0);
  assert.equal(T.phase(t, 10 * 60_000), 'over');
  t = T.extend(T.pause(t, 10 * 60_000), 5 * 60_000);
  assert.equal(T.remaining(t, 0), 5 * 60_000);
  assert.equal(T.start(T.pause(T.start(T.createTimer(1000), 0), 2000), 3000).startedAt, null, 'cannot start a finished timer');
  assert.equal(T.extend(T.createTimer(0), 10 * 60 * 60_000).durationMs, T.MAX_DURATION_MS);
});

test('formatClock pads minutes and seconds', () => {
  assert.equal(T.formatClock(65_000), '01:05');
  assert.equal(T.formatClock(0), '00:00');
  assert.equal(T.formatClock(3_725_000), '1:02:05');
  assert.equal(T.formatClock(500), '00:01', 'rounds up so 0 only shows at the end');
});

test('encodeValue keeps undefined, NaN and Infinity apart from null', () => {
  assert.deepEqual(encodeValue([undefined, null, NaN, -Infinity, 2]), [{ $undefined: true }, null, { $num: 'NaN' }, { $num: '-Infinity' }, 2]);
  const cyclic = { a: 1 };
  cyclic.self = cyclic;
  assert.deepEqual(encodeValue(cyclic), { a: 1, self: { $repr: '[Circular]' } });
  assert.deepEqual(encodeValue(new Set([1])), { $set: [1] });
  assert.equal(formatValue(encodeValue([undefined, 'a', 3n])), '[undefined, "a", 3n]');
  assert.equal(formatCall('f', [[1, 2], 'x']), 'f([1, 2], "x")');
});

test('valuesEqual is deep, strict about types and tolerant of float noise', () => {
  assert.ok(valuesEqual([[1, 2], { a: 'x' }], [[1, 2], { a: 'x' }]));
  assert.ok(!valuesEqual([1, 2], [2, 1]));
  assert.ok(!valuesEqual('1', 1));
  assert.ok(!valuesEqual({ $undefined: true }, null));
  assert.ok(valuesEqual(0.1 + 0.2, 0.3));
  assert.ok(!valuesEqual(1, 2));
  assert.ok(!valuesEqual({ a: 1 }, { a: 1, b: 2 }));
  assert.ok(judgeOutput([[2], [1]], [[1], [2]], 'unordered'));
  assert.ok(!judgeOutput([[2], [1]], [[1], [2]], 'exact'));
});

test('JS harness reports compile errors, runtime errors and console output', () => {
  const bad = runJsCases('function f( {', 'f', [{ id: 's1', args: [] }]);
  assert.match(bad.compileError, /SyntaxError/);
  const missing = runJsCases('const g = 1;', 'f', []);
  assert.match(missing.compileError, /Define a function called f/);
  const { results } = runJsCases('function f(x) { console.log("x is", x, [x]); if (x < 0) throw new RangeError("neg"); return x * 2; }', 'f', [
    { id: 'a', args: [2] },
    { id: 'b', args: [-1] },
  ]);
  assert.deepEqual(results[0].output, 4);
  assert.deepEqual(results[0].logs, ['x is 2 [2]']);
  assert.match(results[1].error, /RangeError: neg/);
});

test('JS harness gives each case a fresh copy of its arguments', () => {
  const shared = [1];
  const { results } = runJsCases('function f(a) { a.push(9); return a.length; }', 'f', [
    { id: 'a', args: [shared] },
    { id: 'b', args: [shared] },
  ]);
  assert.deepEqual(results.map((r) => r.output), [2, 2]);
  assert.deepEqual(shared, [1]);
});
