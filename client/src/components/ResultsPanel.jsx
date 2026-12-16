import { useEffect, useState } from 'react';
import { formatCall, formatValue } from '../../../shared/judge.js';
import { clockTime } from '../lib/format.js';

const STATUS_TEXT = { passed: 'Passed', wrong: 'Wrong answer', error: 'Error', timeout: 'Timed out', skipped: 'Not run' };

function CaseRow({ r, index, fn, open, onToggle }) {
  const label = r.hidden ? `Hidden ${index}` : `Sample ${index}`;
  const detail = !r.hidden || r.args !== undefined;
  const hasLogs = r.logs?.length > 0;
  return (
    <li className={`case case--${r.status}`}>
      <button type="button" className="case__head" onClick={onToggle} aria-expanded={open} disabled={!detail}>
        <span className="case__mark" aria-hidden="true">
          {r.passed ? '✓' : r.status === 'skipped' ? '–' : '✕'}
        </span>
        <span className="case__name">{label}</span>
        <span className="case__status">{STATUS_TEXT[r.status] ?? r.status}</span>
        {r.ms != null && <span className="case__ms">{r.ms < 1 ? '<1' : Math.round(r.ms)} ms</span>}
      </button>
      {open && detail && (
        <div className="case__body">
          <dl>
            <dt>Call</dt>
            <dd>
              <code>{formatCall(fn, r.args)}</code>
            </dd>
            <dt>Expected</dt>
            <dd>
              <code>{formatValue(r.expected)}</code>
            </dd>
            <dt>{r.error ? 'Error' : 'Got'}</dt>
            <dd>
              <code className={r.passed ? '' : 'is-bad'}>{r.error ?? formatValue(r.output)}</code>
            </dd>
          </dl>
          {hasLogs && (
            <pre className="case__logs" aria-label="Console output">
              {r.logs.join('\n')}
            </pre>
          )}
        </div>
      )}
    </li>
  );
}

export function ResultsPanel({ runs, room, role, localRun, remoteRun }) {
  const [selected, setSelected] = useState(null);
  const [open, setOpen] = useState({});
  const latest = runs.at(-1) ?? null;
  const run = runs.find((r) => r.id === selected) ?? latest;
  useEffect(() => {
    setSelected(null);
    // Open the first failure of a new run.
    const first = latest?.results.find((r) => !r.passed && (r.args !== undefined || !r.hidden));
    setOpen(first ? { [first.id]: true } : {});
  }, [latest?.id]);

  const fn = room?.problem.functionName[run?.language ?? room.language];
  const busy = localRun || remoteRun;
  let sampleN = 0;
  let hiddenN = 0;

  return (
    <section className="results" aria-label="Test results">
      <header className="results__head">
        {busy ? (
          <p className="results__busy">
            <span className="spinner" aria-hidden="true" />
            {localRun ? localRun.status : `${remoteRun.author} is ${remoteRun.kind === 'submit' ? 'submitting' : 'running the samples'}…`}
          </p>
        ) : run ? (
          <p className={`results__title ${run.passed === run.total ? 'is-good' : 'is-bad'}`}>
            <strong>
              {run.passed} of {run.total} passed
            </strong>
            <span>
              {run.kind === 'submit' ? 'Submit' : 'Samples'} by {run.author}, {clockTime(run.ts)}
            </span>
          </p>
        ) : (
          <p className="results__title">
            <span>No runs yet. Run the samples to check your code, then submit to include the hidden tests.</span>
          </p>
        )}
        {runs.length > 1 && (
          <select className="results__history" value={run?.id ?? ''} onChange={(e) => setSelected(e.target.value)} aria-label="Earlier runs">
            {[...runs].reverse().map((r, i) => (
              <option key={r.id} value={r.id}>
                {i === 0 ? 'Latest: ' : ''}
                {r.kind === 'submit' ? 'Submit' : 'Run'} {clockTime(r.ts)}, {r.passed}/{r.total}
              </option>
            ))}
          </select>
        )}
      </header>
      {run?.error && <pre className="results__error">{run.error}</pre>}
      {run && (
        <ol className="results__list">
          {run.results.map((r) => (
            <CaseRow
              key={r.id}
              r={r}
              index={r.hidden ? ++hiddenN : ++sampleN}
              fn={fn}
              open={Boolean(open[r.id])}
              onToggle={() => setOpen((o) => ({ ...o, [r.id]: !o[r.id] }))}
            />
          ))}
        </ol>
      )}
      {run && role !== 'interviewer' && run.results.some((r) => r.hidden) && <p className="panel-hint results__foot">Hidden tests show pass or fail only.</p>}
    </section>
  );
}
