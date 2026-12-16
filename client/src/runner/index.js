// Runs code against test cases in a worker, with a hard time limit per case. A case that
// runs too long gets its worker terminated, so an infinite loop can't freeze the tab.
import { LIMITS } from '../../../shared/judge.js';

export const PYODIDE_URL = import.meta.env.VITE_PYODIDE_URL || 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';

const timeoutResult = (c, ms) => ({ id: c.id, output: null, logs: [], ms, error: `Timed out after ${ms / 1000} s. Is there an infinite loop?`, timedOut: true });
const skippedResult = (c) => ({ id: c.id, output: null, logs: [], ms: null, error: 'Not run: an earlier test timed out', skipped: true });

/**
 * Drive one worker through the cases. `makeWorker` returns a worker; `keep` says whether
 * it survives the run (Python keeps its loaded runtime).
 */
function drive({ worker, cases, message, caseTimeoutMs, loadTimeoutMs = 0, onStatus, onTerminate }) {
  return new Promise((resolve) => {
    const results = [];
    let timer = null;
    let settled = false;

    const finish = (error = null, kill = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.onmessage = null;
      worker.onerror = null;
      if (kill) onTerminate();
      resolve({ results, error });
    };

    const armCase = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const current = cases[results.length];
        if (current) results.push(timeoutResult(current, caseTimeoutMs));
        for (const c of cases.slice(results.length)) results.push(skippedResult(c));
        finish(null, true);
      }, caseTimeoutMs);
    };

    worker.onmessage = (event) => {
      const m = event.data ?? {};
      if (m.type === 'status') onStatus?.(m.text);
      else if (m.type === 'ready') {
        onStatus?.(null);
        armCase();
      } else if (m.type === 'load-error') {
        finish(`Python runtime couldn't load. The Pyodide files at ${new URL(PYODIDE_URL).host} could not be reached from this browser, so Python can't run here right now. JavaScript still works. (${m.error})`, true);
      } else if (m.type === 'compile-error') finish(m.error);
      else if (m.type === 'case') {
        results.push(m.result);
        armCase();
      } else if (m.type === 'done') finish(null);
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      finish(event.message || 'The runner stopped unexpectedly.', true);
    };

    if (loadTimeoutMs) {
      timer = setTimeout(() => finish(`Python runtime couldn't load in ${loadTimeoutMs / 1000} s. Check the connection and try again.`, true), loadTimeoutMs);
    } else armCase();
    worker.postMessage(message);
  });
}

function runJavaScript({ code, functionName, cases }) {
  const worker = new Worker(new URL('./js.worker.js', import.meta.url));
  return drive({
    worker,
    cases,
    message: { code, functionName, cases },
    caseTimeoutMs: LIMITS.jsCaseTimeoutMs,
    onTerminate: () => {},
  }).finally(() => worker.terminate());
}

let pyWorker = null;
let pyLoaded = false;

function runPython({ code, functionName, cases, onStatus }) {
  if (!pyWorker) {
    pyWorker = new Worker(new URL('./py.worker.js', import.meta.url));
    pyLoaded = false;
  }
  const worker = pyWorker;
  return drive({
    worker,
    cases,
    message: { code, functionName, cases, indexURL: PYODIDE_URL },
    caseTimeoutMs: LIMITS.pyCaseTimeoutMs,
    loadTimeoutMs: pyLoaded ? 0 : LIMITS.pyLoadTimeoutMs,
    onStatus: (text) => {
      if (text === null) pyLoaded = true;
      onStatus?.(text);
    },
    onTerminate: () => {
      // A stuck Python can't be interrupted from outside, so the worker goes and the
      // next run loads a fresh runtime.
      worker.terminate();
      if (pyWorker === worker) pyWorker = null;
    },
  });
}

/**
 * @returns {Promise<{ results: object[], error: string | null }>}
 */
export function runCode({ language, code, functionName, cases, onStatus }) {
  const plain = cases.map(({ id, args }) => ({ id, args }));
  if (language === 'python') return runPython({ code, functionName, cases: plain, onStatus });
  return runJavaScript({ code, functionName, cases: plain });
}
