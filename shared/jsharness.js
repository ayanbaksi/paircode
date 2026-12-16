// Runs a JavaScript solution against test cases. The browser worker uses it inside a
// Web Worker; the test suite and the demo bot use it directly with trusted code.
import { encodeValue, LIMITS } from './judge.js';

const clip = (s) => (s.length > LIMITS.logLineChars ? `${s.slice(0, LIMITS.logLineChars)}…` : s);

function stringify(arg) {
  if (typeof arg === 'string') return arg;
  try {
    const encoded = encodeValue(arg);
    return typeof encoded === 'object' ? JSON.stringify(encoded) : String(encoded);
  } catch {
    return String(arg);
  }
}

/**
 * A console replacement. Lines go into `box.lines`, so the caller can point it at a new
 * array before each test case.
 */
export function makeConsole(box) {
  const write = (prefix) => (...args) => {
    const sink = box.lines;
    if (sink.length >= LIMITS.logLines) {
      if (sink.length === LIMITS.logLines) sink.push('… more output was cut');
      return;
    }
    sink.push(clip(prefix + args.map(stringify).join(' ')));
  };
  return { log: write(''), info: write(''), debug: write(''), warn: write('warn: '), error: write('error: '), table: write('') };
}

/** Pull a readable message (with the line inside the solution, when the engine gives one) out of an error. */
export function describeError(err) {
  if (err === null || typeof err !== 'object') return `Uncaught ${stringify(err)}`;
  const name = err.name || 'Error';
  const line = /<anonymous>:(\d+):(\d+)/.exec(err.stack || '');
  // new Function adds two lines of wrapper before the user's first line.
  const where = line ? ` (line ${Math.max(1, Number(line[1]) - 3)})` : '';
  return `${name}: ${err.message}${where}`;
}

/**
 * Compile `code` and return the function named `fnName`.
 * Throws an Error with a friendly message if it doesn't compile or isn't defined.
 */
export function compileSolution(code, fnName, sinkConsole) {
  if (!/^[A-Za-z_$][\w$]*$/.test(fnName)) throw new Error(`Bad function name ${fnName}`);
  let factory;
  try {
    factory = new Function('console', `"use strict";\n${code}\n;return typeof ${fnName} === "function" ? ${fnName} : undefined;`);
  } catch (err) {
    throw new Error(describeError(err));
  }
  let fn;
  try {
    fn = factory(sinkConsole);
  } catch (err) {
    throw new Error(describeError(err));
  }
  if (typeof fn !== 'function') throw new Error(`Define a function called ${fnName}.`);
  return fn;
}

const now = () => (globalThis.performance ? performance.now() : Date.now());

/** Run one case. Returns { id, output, logs, error, ms }. */
export function runCase(fn, testCase, logs = []) {
  const args = JSON.parse(JSON.stringify(testCase.args ?? []));
  const start = now();
  try {
    const value = fn(...args);
    return { id: testCase.id, output: encodeValue(value), logs, error: null, ms: Math.round((now() - start) * 100) / 100 };
  } catch (err) {
    return { id: testCase.id, output: null, logs, error: describeError(err), ms: Math.round((now() - start) * 100) / 100 };
  }
}

/**
 * Run every case in-process. Only for trusted code (tests, demo bot): there is no timeout.
 * Returns { results, compileError }.
 */
export function runJsCases(code, fnName, cases) {
  const box = { lines: [] };
  let fn;
  try {
    fn = compileSolution(code, fnName, makeConsole(box));
  } catch (err) {
    return { compileError: err.message, results: [] };
  }
  const results = cases.map((c) => {
    box.lines = [];
    return runCase(fn, c, box.lines);
  });
  return { results, compileError: null };
}
