import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { PROBLEMS, listProblems, problemView } from '../server/problems/index.js';
import { runJsCases } from '../shared/jsharness.js';
import { judgeOutput } from '../shared/judge.js';
import { PY_CLI } from '../shared/pyharness.js';

const python = (() => {
  for (const bin of ['python3', 'python']) {
    const r = spawnSync(bin, ['-c', 'import sys; print(sys.version_info[0])']);
    if (r.status === 0 && r.stdout.toString().trim() === '3') return bin;
  }
  return null;
})();

function runPython(code, fn, cases) {
  const r = spawnSync(python, ['-c', PY_CLI], { input: JSON.stringify({ code, fn, cases }), timeout: 20_000 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return JSON.parse(r.stdout.toString());
}

const failures = (problem, out, cases) =>
  out.results
    .map((r, i) => ({ r, c: cases[i] }))
    .filter(({ r, c }) => r.error || !judgeOutput(r.output, c.expected, problem.compare))
    .map(({ r, c }) => `${c.id}: got ${JSON.stringify(r.output)} ${r.error ?? ''}`);

test('the bank has 10 original problems across all difficulties with unique ids', () => {
  assert.equal(PROBLEMS.length, 10);
  assert.equal(new Set(PROBLEMS.map((p) => p.id)).size, PROBLEMS.length);
  const counts = Object.groupBy(PROBLEMS, (p) => p.difficulty);
  for (const d of ['easy', 'medium', 'hard']) assert.ok(counts[d]?.length >= 2, `needs ${d} problems`);
  for (const p of PROBLEMS) {
    assert.ok(p.statement.length > 200, `${p.id} statement`);
    assert.ok(p.samples.length >= 2 && p.hidden.length >= 4, `${p.id} tests`);
    for (const lang of ['javascript', 'python']) {
      assert.ok(p.starter[lang].includes(p.functionName[lang]), `${p.id} ${lang} starter names the function`);
      assert.ok(p.solution[lang], `${p.id} ${lang} solution`);
    }
  }
  assert.equal(listProblems()[0].samples, PROBLEMS[0].samples.length);
});

test('candidates never get hidden tests or solutions; interviewers do', () => {
  const p = PROBLEMS[3];
  const cand = problemView(p, 'candidate');
  assert.equal(cand.hidden, undefined);
  assert.equal(cand.solution, undefined);
  assert.equal(cand.hiddenCount, p.hidden.length);
  const int = problemView(p, 'interviewer');
  assert.equal(int.hidden.length, p.hidden.length);
  assert.ok(int.solution.javascript);
});

for (const p of PROBLEMS) {
  test(`${p.id}: JavaScript reference solution passes every sample and hidden test`, () => {
    const cases = [...p.samples, ...p.hidden];
    const out = runJsCases(p.solution.javascript, p.functionName.javascript, cases);
    assert.equal(out.compileError, null);
    assert.deepEqual(failures(p, out, cases), []);
  });

  test(`${p.id}: Python reference solution passes every sample and hidden test`, { skip: python ? false : 'python3 is not installed' }, () => {
    const cases = [...p.samples, ...p.hidden];
    const out = runPython(p.solution.python, p.functionName.python, cases);
    assert.equal(out.compileError, null);
    assert.deepEqual(failures(p, out, cases), []);
  });
}

test('starter code compiles in both languages but does not solve the problem', { skip: python ? false : 'python3 is not installed' }, () => {
  for (const p of PROBLEMS) {
    const cases = [...p.samples, ...p.hidden];
    const js = runJsCases(p.starter.javascript, p.functionName.javascript, cases);
    assert.equal(js.compileError, null, p.id);
    assert.ok(failures(p, js, cases).length > 0, `${p.id} JS starter should fail`);
    const py = runPython(p.starter.python, p.functionName.python, cases);
    assert.equal(py.compileError, null, p.id);
    assert.ok(failures(p, py, cases).length > 0, `${p.id} Python starter should fail`);
  }
});

test('the Python harness reports syntax errors, exceptions with line numbers and print output', { skip: python ? false : 'python3 is not installed' }, () => {
  const bad = runPython('def f(:\n  pass', 'f', []);
  assert.match(bad.compileError, /SyntaxError/);
  const out = runPython('def f(x):\n    print("x is", x)\n    if x < 0:\n        raise ValueError("neg")\n    return {"twice": x * 2, "t": (1, 2)}', 'f', [
    { id: 'a', args: [3] },
    { id: 'b', args: [-1] },
  ]);
  assert.deepEqual(out.results[0].output, { twice: 6, t: [1, 2] });
  assert.deepEqual(out.results[0].logs, ['x is 3']);
  assert.match(out.results[1].error, /ValueError: neg \(line 4\)/);
});
