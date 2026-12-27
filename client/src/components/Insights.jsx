// "How the session went": typing over time with the test runs on the same axis, and the
// handful of moments an interviewer looks for.
import { useMemo } from 'react';
import { sessionInsights } from '../../../shared/insights.js';
import { minutesLabel, sinceStart } from '../lib/format.js';

const W = 1000;
const H = 190;
const UP = 118;

export function Insights({ frames, runs, start, end, at, onSeek }) {
  const s = useMemo(() => sessionInsights({ frames, runs, start, end, bucketMs: Math.max(20_000, Math.ceil((end - start) / 90 / 10_000) * 10_000) }), [frames, runs, start, end]);
  const x = (ts) => ((ts - start) / (end - start)) * W;
  const max = Math.max(1, ...s.buckets.map((b) => Math.max(b.added, b.removed)));
  const bw = W / s.buckets.length;
  const total = end - start;
  const step = [1, 2, 5, 10, 15, 30].find((m) => total / (m * 60_000) <= 9) ?? 60;
  const ticks = [];
  for (let m = step; m * 60_000 < total * 0.98; m += step) ticks.push(m);
  const moments = [
    { label: 'Started typing', ts: s.firstEditAt, none: 'Never' },
    { label: 'First test run', ts: s.firstRunAt, none: 'No runs' },
    { label: 'Samples first passed', ts: s.firstPassAt, none: 'Not reached' },
    { label: 'All tests passed', ts: s.solvedAt, none: 'Not reached' },
  ];
  const lead = s.people[0];
  // Runs close together would cover each other, so those drop to the next row.
  const rows = [-1, -1, -1];
  const placed = [...runs]
    .sort((a, b) => a.ts - b.ts)
    .map((r) => {
      const at = x(r.ts) / W;
      const row = Math.max(0, rows.findIndex((last) => at - last > 0.045));
      rows[row] = at;
      return { r, at, row };
    });
  const depth = Math.max(0, ...placed.map((p) => p.row));
  return (
    <section className="insights" aria-labelledby="insights-title">
      <h2 id="insights-title">How the session went</h2>
      <ol className="insights__moments">
        {moments.map((m) => (
          <li key={m.label} className={m.ts ? '' : 'is-none'}>
            <span>{m.label}</span>
            {m.ts ? (
              <button type="button" onClick={() => onSeek(m.ts)} title="Jump the replay here">
                {minutesLabel(m.ts - start)} in
              </button>
            ) : (
              <strong>{m.none}</strong>
            )}
          </li>
        ))}
      </ol>
      <div className="insights__chart">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Typing over ${minutesLabel(total)}: ${s.added} characters written, ${s.removed} deleted, ${s.runs} test runs`} onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onSeek(start + ((e.clientX - r.left) / r.width) * total);
        }}>
          {s.pauses.map((p) => (
            <rect key={p.from} className="in-pause" x={x(p.from)} width={x(p.to) - x(p.from)} y={0} height={H} />
          ))}
          {s.buckets.map((b, i) => (
            <g key={i}>
              <rect className="in-add" x={i * bw + bw * 0.12} width={bw * 0.76} y={UP - (b.added / max) * (UP - 6)} height={(b.added / max) * (UP - 6)} />
              <rect className="in-del" x={i * bw + bw * 0.12} width={bw * 0.76} y={UP + 1} height={(b.removed / max) * (H - UP - 4)} />
            </g>
          ))}
          <line className="in-base" x1={0} x2={W} y1={UP} y2={UP} />
          <line className="in-now" x1={x(at)} x2={x(at)} y1={0} y2={H} />
        </svg>
        <div className="insights__runs" style={{ height: 34 + depth * 26 }}>
          {placed.map(({ r, at: left, row }) => (
            <button key={r.id} type="button" className={r.passed === r.total ? 'is-good' : 'is-bad'} style={{ left: `${left * 100}%`, top: row * 26 }} onClick={() => onSeek(r.ts)} aria-label={`Test run at ${sinceStart(r.ts, start)}: ${r.passed} of ${r.total} passed`} title={`${r.passed} of ${r.total} passed at ${sinceStart(r.ts, start)}`}>
              {r.passed}/{r.total}
            </button>
          ))}
        </div>
        <div className="insights__axis" aria-hidden="true">
          {ticks.map((m) => (
            <span key={m} style={{ left: `${((m * 60_000) / total) * 100}%` }}>
              {m} min
            </span>
          ))}
        </div>
      </div>
      <ul className="insights__key">
        <li>
          <i className="in-add" /> written
        </li>
        <li>
          <i className="in-del" /> deleted
        </li>
        <li>
          <i className="in-pause" /> a minute or more without typing
        </li>
      </ul>
      <div className="insights__facts">
        <p>
          {lead ? (
            <>
              <b>{lead.name}</b> typed {Math.round(lead.share * 100)}% of the code, and {s.rewrittenPct < 10 ? 'kept nearly all of it' : `${s.rewrittenPct}% of what was written was later deleted or replaced`}.
            </>
          ) : (
            'Nobody typed in this session.'
          )}
        </p>
        {s.longestPause && (
          <p>
            The longest pause was <b>{minutesLabel(s.longestPause.ms)}</b>, from{' '}
            <button type="button" className="link-btn" onClick={() => onSeek(s.longestPause.from)}>
              {sinceStart(s.longestPause.from, start)}
            </button>
            .
          </p>
        )}
        <p>
          {s.pastes.length ? (
            <>
              {s.pastes.length === 1 ? 'One edit' : `${s.pastes.length} edits`} arrived as a block and may have been pasted:{' '}
              {s.pastes.slice(0, 4).map((p, i) => (
                <span key={p.ts}>
                  {i > 0 && ', '}
                  <button type="button" className="link-btn" onClick={() => onSeek(p.ts)}>
                    {p.chars} characters at {sinceStart(p.ts, start)}
                  </button>
                </span>
              ))}
              .
            </>
          ) : (
            'No large blocks were pasted in.'
          )}
        </p>
      </div>
    </section>
  );
}
