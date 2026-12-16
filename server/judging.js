// Turning what a runner reported into stored, judged results.
import { judgeOutput, LIMITS } from '../shared/judge.js';

const MAX_OUTPUT_JSON = 8_000;

function capOutput(value) {
  try {
    const text = JSON.stringify(value ?? null);
    return text.length > MAX_OUTPUT_JSON ? { $repr: `[output too large: ${text.length} characters]` } : JSON.parse(text);
  } catch {
    return { $repr: '[unreadable output]' };
  }
}

const cleanLogs = (logs) =>
  (Array.isArray(logs) ? logs : [])
    .slice(0, LIMITS.logLines + 1)
    .map((l) => String(l).slice(0, LIMITS.logLineChars));

/** The cases a run sends to the runner: samples with expected values, hidden ones without. */
export function casesFor(problem, kind) {
  return [
    ...problem.samples.map((c) => ({ id: c.id, args: c.args, expected: c.expected, hidden: false })),
    ...(kind === 'submit' ? problem.hidden.map((c) => ({ id: c.id, args: c.args, hidden: true })) : []),
  ];
}

/**
 * Judge reported results. The server is the judge: hidden expected values never leave it.
 * @param {object} problem
 * @param {{ id: string, hidden: boolean }[]} cases
 * @param {object[]} reported  what the runner sent back
 * @param {string|null} setupError  a compile error or "runtime couldn't load"
 */
export function judgeResults(problem, cases, reported, setupError = null) {
  const byId = new Map((Array.isArray(reported) ? reported : []).filter((r) => r && typeof r.id === 'string').map((r) => [r.id, r]));
  const expectedById = new Map([...problem.samples, ...problem.hidden].map((c) => [c.id, c.expected]));
  const compare = problem.compare ?? 'exact';
  return cases.map((c) => {
    const r = byId.get(c.id);
    const base = { id: c.id, hidden: c.hidden, args: c.args, expected: expectedById.get(c.id) };
    if (setupError || !r) {
      return { ...base, passed: false, status: setupError ? 'error' : 'skipped', output: null, error: setupError ?? 'Not run', logs: [], ms: null };
    }
    const error = typeof r.error === 'string' ? r.error.slice(0, 2000) : null;
    const output = capOutput(r.output);
    const passed = !error && judgeOutput(output, base.expected, compare);
    const status = passed ? 'passed' : r.timedOut ? 'timeout' : r.skipped ? 'skipped' : error ? 'error' : 'wrong';
    return { ...base, passed, status, output, error, logs: cleanLogs(r.logs), ms: Number.isFinite(r.ms) ? Math.round(r.ms * 100) / 100 : null };
  });
}
