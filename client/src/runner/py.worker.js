// Runs Python with Pyodide (CPython compiled to WebAssembly), loaded on first use.
import { PY_HARNESS } from '../../../shared/pyharness.js';

let ready = null;

async function load(indexURL) {
  self.importScripts(`${indexURL}pyodide.js`);
  const pyodide = await self.loadPyodide({ indexURL, stdout: () => {}, stderr: () => {} });
  pyodide.runPython(PY_HARNESS);
  return pyodide;
}

self.onmessage = async (event) => {
  const { code, functionName, cases, indexURL } = event.data;
  if (!ready) {
    self.postMessage({ type: 'status', text: 'Loading the Python runtime (first run only)…' });
    ready = load(indexURL);
  }
  let pyodide;
  try {
    pyodide = await ready;
  } catch (err) {
    ready = null;
    self.postMessage({ type: 'load-error', error: String(err?.message ?? err) });
    return;
  }
  self.postMessage({ type: 'ready' });
  const loaded = JSON.parse(pyodide.globals.get('__pc_load')(code, functionName));
  if (loaded.error) {
    self.postMessage({ type: 'compile-error', error: loaded.error });
    return;
  }
  const runCase = pyodide.globals.get('__pc_case');
  for (const c of cases) self.postMessage({ type: 'case', result: JSON.parse(runCase(JSON.stringify(c))) });
  self.postMessage({ type: 'done' });
};
