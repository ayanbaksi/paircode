// Runs a JavaScript solution in a dedicated worker. The page kills this worker when a
// test case runs past its time limit, which is what stops infinite loops.
//
// This is a practice sandbox, not a security boundary: a worker has no DOM, no cookies
// and no localStorage, and the network APIs are removed below, but it still runs in the
// page's origin. See the README.
import { compileSolution, makeConsole, runCase } from '../../../shared/jsharness.js';

const post = self.postMessage.bind(self);
const BLOCKED = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'postMessage'];
for (const name of BLOCKED) {
  for (const target of [self, Object.getPrototypeOf(self), Object.getPrototypeOf(Object.getPrototypeOf(self))]) {
    try {
      Object.defineProperty(target, name, { value: undefined, writable: false, configurable: false });
    } catch {}
  }
}

self.onmessage = (event) => {
  self.onmessage = null;
  const { code, functionName, cases } = event.data;
  const box = { lines: [] };
  let fn;
  try {
    fn = compileSolution(code, functionName, makeConsole(box));
  } catch (err) {
    post({ type: 'compile-error', error: err.message });
    return;
  }
  const setup = box.lines;
  cases.forEach((c, i) => {
    box.lines = i === 0 ? setup : [];
    post({ type: 'case', result: runCase(fn, c, box.lines) });
  });
  post({ type: 'done' });
};
