// Turning run results into verdicts. Used by the browser runner (to encode what a
// solution returned), by the server (to judge it) and by the test suite.

const MAX_DEPTH = 40;

/**
 * Encode any JavaScript value as plain JSON so it can cross a worker boundary and a
 * socket without losing the difference between undefined, NaN and null.
 */
export function encodeValue(value, depth = 0, seen = new Set()) {
  if (depth > MAX_DEPTH) return { $repr: '[nested too deep]' };
  if (value === undefined) return { $undefined: true };
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return { $num: 'NaN' };
    if (value === Infinity) return { $num: 'Infinity' };
    if (value === -Infinity) return { $num: '-Infinity' };
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value === 'bigint') return { $bigint: value.toString() };
  if (typeof value === 'function') return { $repr: `[Function ${value.name || 'anonymous'}]` };
  if (typeof value === 'symbol') return { $repr: value.toString() };
  if (seen.has(value)) return { $repr: '[Circular]' };
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((v) => encodeValue(v, depth + 1, seen));
    if (value instanceof Set) return { $set: [...value].map((v) => encodeValue(v, depth + 1, seen)) };
    if (value instanceof Map) return { $map: [...value].map(([k, v]) => [encodeValue(k, depth + 1, seen), encodeValue(v, depth + 1, seen)]) };
    if (value instanceof Date) return { $repr: value.toISOString() };
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = encodeValue(v, depth + 1, seen);
    return out;
  } finally {
    seen.delete(value);
  }
}

const isTagged = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** A short, readable rendering of an encoded value for the results panel and reports. */
export function formatValue(value, max = 400) {
  const render = (v) => {
    if (v === null) return 'null';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v !== 'object') return String(v);
    if (Array.isArray(v)) return `[${v.map(render).join(', ')}]`;
    if (v.$undefined) return 'undefined';
    if ('$num' in v) return v.$num;
    if ('$bigint' in v) return `${v.$bigint}n`;
    if ('$repr' in v) return v.$repr;
    if ('$set' in v) return `Set {${v.$set.map(render).join(', ')}}`;
    if ('$map' in v) return `Map {${v.$map.map(([k, x]) => `${render(k)} => ${render(x)}`).join(', ')}}`;
    return `{${Object.entries(v).map(([k, x]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${render(x)}`).join(', ')}}`;
  };
  const text = render(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Render a call such as `merge([1, 2], 3)` for a test row. */
export function formatCall(fn, args = []) {
  return `${fn}(${args.map((a) => formatValue(a, 160)).join(', ')})`;
}

function numbersClose(a, b) {
  if (Number.isInteger(a) && Number.isInteger(b)) return a === b;
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

/** Deep equality between an encoded result and an expected JSON value. */
export function valuesEqual(actual, expected) {
  if (typeof actual === 'number' && typeof expected === 'number') return numbersClose(actual, expected);
  if (actual === expected) return true;
  if (actual === null || expected === null || typeof actual !== 'object' || typeof expected !== 'object') return false;
  if (Array.isArray(actual) !== Array.isArray(expected)) return false;
  if (Array.isArray(actual)) {
    return actual.length === expected.length && actual.every((v, i) => valuesEqual(v, expected[i]));
  }
  if (isTagged(actual) && ('$undefined' in actual || '$num' in actual || '$repr' in actual)) return false;
  const ka = Object.keys(actual).sort();
  const kb = Object.keys(expected).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && valuesEqual(actual[k], expected[k]));
}

const canonical = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));

/**
 * Judge one output against the expected value.
 * compare: "exact" (default) or "unordered" (the top-level list may come back in any order).
 */
export function judgeOutput(actual, expected, compare = 'exact') {
  if (compare === 'unordered' && Array.isArray(actual) && Array.isArray(expected)) {
    if (actual.length !== expected.length) return false;
    const a = actual.map(canonical).sort();
    const b = expected.map(canonical).sort();
    return a.every((v, i) => v === b[i]);
  }
  return valuesEqual(actual, expected);
}

/** Limits shared by the runner, the server and the UI. */
export const LIMITS = {
  codeChars: 50_000,
  logLines: 100,
  logLineChars: 1_000,
  jsCaseTimeoutMs: 3_000,
  pyCaseTimeoutMs: 6_000,
  pyLoadTimeoutMs: 45_000,
  runReportTimeoutMs: 90_000,
};
