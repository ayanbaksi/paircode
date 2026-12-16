// Input validation for everything that arrives over HTTP or a socket.
import { DIFFICULTIES, getProblem, LANGUAGES } from './problems/index.js';
import { LIMITS } from '../shared/judge.js';

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const fail = (message) => {
  throw new ValidationError(message);
};

/** Trim, collapse control characters and enforce a length range. */
export function cleanText(value, { field, min = 0, max = 200, multiline = false } = {}) {
  if (value == null) value = '';
  if (typeof value !== 'string') fail(`${field} must be text`);
  let text = value.replace(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, multiline ? '' : ' ');
  text = text.trim();
  if (text.length < min) fail(min === 1 ? `${field} is required` : `${field} needs at least ${min} characters`);
  if (text.length > max) fail(`${field} can be at most ${max} characters`);
  return text;
}

export const cleanName = (value, field = 'Name') => cleanText(value, { field, min: 1, max: 40 });

export function cleanLanguage(value) {
  if (!LANGUAGES.includes(value)) fail('Language must be javascript or python');
  return value;
}

export function cleanDuration(minutes) {
  const n = Number(minutes);
  if (!Number.isInteger(n) || n < 5 || n > 180) fail('Duration must be a whole number of minutes from 5 to 180');
  return n * 60_000;
}

const JS_IDENT = /^[A-Za-z_$][\w$]{0,59}$/;
const PY_IDENT = /^[A-Za-z_]\w{0,59}$/;

const toSnake = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/\$/g, '').toLowerCase();

function cleanCases(list, field, { min, max }) {
  if (!Array.isArray(list)) fail(`${field} must be a list`);
  if (list.length < min || list.length > max) fail(`${field} needs ${min} to ${max} tests`);
  return list.map((c, i) => {
    if (!c || typeof c !== 'object' || !Array.isArray(c.args)) fail(`${field} test ${i + 1} needs an args list`);
    if (!('expected' in c)) fail(`${field} test ${i + 1} needs an expected value`);
    return { args: JSON.parse(JSON.stringify(c.args)), expected: JSON.parse(JSON.stringify(c.expected ?? null)) };
  });
}

/**
 * Validate an interviewer-written problem and fill in what can be derived: Python
 * function name and starter code from the parameter names.
 */
export function cleanCustomProblem(input) {
  if (!input || typeof input !== 'object') fail('Custom problem is missing');
  if (JSON.stringify(input).length > 60_000) fail('Custom problem is too large');
  const title = cleanText(input.title, { field: 'Title', min: 3, max: 80 });
  const statement = cleanText(input.statement, { field: 'Statement', min: 10, max: 8000, multiline: true });
  const difficulty = DIFFICULTIES.includes(input.difficulty) ? input.difficulty : 'medium';
  const jsName = cleanText(input.functionName, { field: 'Function name', min: 1, max: 60 });
  if (!JS_IDENT.test(jsName)) fail('Function name must be a valid identifier, like mergeBookings');
  const pyName = toSnake(jsName);
  if (!PY_IDENT.test(pyName)) fail('Function name must also work in Python');
  const params = cleanText(input.params ?? '', { field: 'Parameters', max: 200 })
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  for (const p of params) if (!JS_IDENT.test(p) || !PY_IDENT.test(toSnake(p))) fail(`Parameter "${p}" is not a valid name`);
  if (params.length > 8) fail('At most 8 parameters');
  const samples = cleanCases(input.samples, 'Sample tests', { min: 1, max: 10 });
  const hidden = cleanCases(input.hidden ?? [], 'Hidden tests', { min: 0, max: 20 });
  for (const c of [...samples, ...hidden]) {
    if (params.length && c.args.length !== params.length) fail(`Every test needs ${params.length} argument${params.length === 1 ? '' : 's'} (${params.join(', ')})`);
  }
  const pyParams = params.map(toSnake);
  return {
    id: `custom-${Date.now().toString(36)}`,
    custom: true,
    title,
    difficulty,
    tags: ['custom'],
    summary: '',
    statement,
    functionName: { javascript: jsName, python: pyName },
    starter: {
      javascript: `function ${jsName}(${params.join(', ')}) {\n  // Your code here\n}\n`,
      python: `def ${pyName}(${pyParams.join(', ')}):\n    # Your code here\n    pass\n`,
    },
    compare: input.compare === 'unordered' ? 'unordered' : 'exact',
    samples: samples.map((c, i) => ({ id: `s${i + 1}`, ...c })),
    hidden: hidden.map((c, i) => ({ id: `h${i + 1}`, ...c })),
    solution: null,
  };
}

/** Resolve { problemId } or { customProblem } into a full problem object. */
export function resolveProblem({ problemId, customProblem }) {
  if (customProblem) return cleanCustomProblem(customProblem);
  const problem = typeof problemId === 'string' ? getProblem(problemId) : null;
  if (!problem) fail('Pick a problem from the bank or write a custom one');
  return problem;
}

const SCORE_FIELDS = ['problemSolving', 'codeQuality', 'communication', 'testing'];
export const RECOMMENDATIONS = ['strong_no', 'no', 'yes', 'strong_yes'];

export function cleanScorecard(input) {
  if (!input || typeof input !== 'object') fail('Scorecard is missing');
  const out = {};
  for (const f of SCORE_FIELDS) {
    const v = input[f];
    if (v == null || v === '') out[f] = null;
    else if (Number.isInteger(v) && v >= 1 && v <= 4) out[f] = v;
    else fail(`${f} must be 1 to 4`);
  }
  out.recommendation = input.recommendation == null || input.recommendation === '' ? null : RECOMMENDATIONS.includes(input.recommendation) ? input.recommendation : fail('Unknown recommendation');
  out.summary = cleanText(input.summary ?? '', { field: 'Summary', max: 2000, multiline: true });
  return out;
}

export const SCORECARD_FIELDS = SCORE_FIELDS;

export function cleanCode(code) {
  if (typeof code !== 'string') fail('Code must be text');
  if (code.length > LIMITS.codeChars) fail('Code is too long');
  return code;
}
