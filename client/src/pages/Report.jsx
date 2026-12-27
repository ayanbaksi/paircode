import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, downloadReport } from '../lib/api.js';
import { resolveKey, saveRoom } from '../lib/storage.js';
import { buildFrames, changedRange, frameIndexAt, fromBase64 } from '../../../shared/replay.js';
import { formatCall, formatValue } from '../../../shared/judge.js';
import { clockTime, dateTime, LANGUAGE_LABEL, minutesLabel, RECOMMENDATION_LABEL, SCORE_FIELDS, sinceStart } from '../lib/format.js';
import { boardFrames } from '../../../shared/board.js';
import { BoardSvg } from '../components/BoardSvg.jsx';
import { Insights } from '../components/Insights.jsx';
import { ReplayEditor } from '../editor/ReplayEditor.jsx';
import { Difficulty, Logo, Segmented, ThemeToggle } from '../components/ui.jsx';
import { Screen } from './Room.jsx';
import NotFound from './NotFound.jsx';

export default function ReportPage() {
  const { id } = useParams();
  const [key, setKey] = useState(() => resolveKey(id));
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    document.title = 'Report | PairCode';
    setError(null);
    if (!key) return setError({ status: 403 });
    api('GET', `/rooms/${id}/report`, { key }).then(setData, (e) => setError({ status: e.status, message: e.message }));
  }, [id, key]);

  if (error?.status === 404) return <NotFound what="room" />;
  if (error?.status === 403) return <KeyPrompt id={id} onKey={setKey} wrong={Boolean(key)} />;
  if (error) return <Screen title="Can't load the report" text={error.message} />;
  if (!data) return <Screen title="Loading the report…" spinner />;
  return <ReportView data={data} roomKey={key} />;
}

function KeyPrompt({ id, onKey, wrong }) {
  const [value, setValue] = useState('');
  return (
    <Screen title="This report is for the interviewer" text={wrong ? 'That key does not match this room.' : 'Paste the interviewer link (or just its key) to open it. Candidate links cannot open reports.'}>
      <form
        className="key-form"
        onSubmit={(e) => {
          e.preventDefault();
          const k = /key=([\w-]+)/.exec(value)?.[1] ?? value.trim();
          if (!k) return;
          saveRoom({ id, key: k });
          onKey(k);
        }}
      >
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://…/r/abc-defg-hjk#key=…" aria-label="Interviewer link or key" />
        <button type="submit" className="btn btn--accent">
          Open the report
        </button>
      </form>
    </Screen>
  );
}

const SPEEDS = [1, 4, 16, 60];

function useReplay(data) {
  const { frames, drawings } = useMemo(() => {
    const updates = data.updates.map((u) => ({ ts: u.ts, author: u.author, data: fromBase64(u.data) }));
    return { frames: buildFrames(updates), drawings: boardFrames(updates) };
  }, [data]);
  const room = data.room;
  const start = room.startedAt ?? frames[0]?.ts ?? room.createdAt;
  const first = Math.min(frames[0]?.ts ?? start, start);
  const last = Math.max(room.endedAt ?? 0, frames.at(-1)?.ts ?? 0, data.runs.at(-1)?.ts ?? 0, data.notes.at(-1)?.ts ?? 0, first + 1000);
  return { frames, drawings, start, first, last };
}

function ReportView({ data, roomKey }) {
  const { room, runs, notes, messages } = data;
  const { frames, drawings, start, first, last } = useReplay(data);
  const [view, setView] = useState('code');
  const [t, setT] = useState(last);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(16);
  const [openRun, setOpenRun] = useState(null);
  const [exporting, setExporting] = useState(null);
  const replayRef = useRef(null);
  const raf = useRef(null);
  const practice = room.mode === 'practice';

  useEffect(() => {
    document.title = `${room.problem.title} report | PairCode`;
  }, [room.problem.title]);

  useEffect(() => {
    if (!playing) return undefined;
    let prev = performance.now();
    const tick = (now) => {
      const dt = now - prev;
      prev = now;
      setT((cur) => {
        const next = cur + dt * speed;
        if (next >= last) {
          setPlaying(false);
          return last;
        }
        return next;
      });
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing, speed, last]);

  const idx = frameIndexAt(frames, t);
  const frame = frames[idx];
  const text = frame?.text ?? '';
  const drawing = drawings[frameIndexAt(drawings, t)];
  const change = useMemo(() => (idx > 0 ? changedRange(frames[idx - 1].text, text) : null), [frames, idx, text]);

  const seek = useCallback((ts, scroll = false) => {
    setPlaying(false);
    setT(Math.max(first, Math.min(last, ts)));
    if (scroll) replayRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [first, last]);

  const span = last - first;
  const pct = (ts) => `${((ts - first) / span) * 100}%`;

  const events = useMemo(
    () =>
      [...runs.map((r) => ({ type: 'run', ts: r.ts, run: r })), ...(practice ? [] : notes.map((n) => ({ type: 'note', ts: n.ts, note: n })))].sort((a, b) => a.ts - b.ts),
    [runs, notes, practice],
  );
  const currentEvent = events.filter((e) => e.ts <= t).at(-1);
  const card = room.scorecard;
  const fn = room.problem.functionName[room.language];
  const chat = messages.filter((m) => m.kind === 'chat');
  const scoreValues = SCORE_FIELDS.map((f) => card?.[f.key]).filter(Boolean);
  const avg = scoreValues.length ? (scoreValues.reduce((a, b) => a + b, 0) / scoreValues.length).toFixed(1) : null;

  return (
    <div className="report">
      <header className="site-header site-header--report">
        <Logo />
        <nav>
          <Link to="/dashboard">Your sessions</Link>
          <Link to={`/r/${room.id}`}>Open the room</Link>
          <ThemeToggle />
        </nav>
      </header>

      <section className="report__head">
        <div>
          <p className="report__kicker">{practice ? 'Practice session' : 'Interview report'}</p>
          <h1>{room.problem.title}</h1>
          <p className="report__facts">
            <Difficulty level={room.problem.difficulty} />
            <span>{LANGUAGE_LABEL[room.language]}</span>
            {!practice && (
              <span>
                {room.candidateName ?? 'Candidate'} with {room.interviewerName}
              </span>
            )}
            <span>{dateTime(start)}</span>
            {room.endedAt && <span>{minutesLabel(room.endedAt - start)}</span>}
            {room.status !== 'ended' && <span className="tag tag--live">Still open</span>}
          </p>
        </div>
        <div className="report__verdict">
          {!practice && (
            <div className={`verdict verdict--${card?.recommendation ?? 'none'}`}>
              <span className="verdict__label">{card?.recommendation ? RECOMMENDATION_LABEL[card.recommendation] : 'No recommendation'}</span>
              <span className="verdict__score">{avg ? `${avg} of 4 on average` : 'Not scored'}</span>
            </div>
          )}
          <button
            type="button"
            className="btn"
            disabled={exporting === 'busy'}
            onClick={async () => {
              setExporting('busy');
              try {
                await downloadReport(room.id, roomKey);
                setExporting(null);
              } catch (e) {
                setExporting(e.message);
              }
            }}
          >
            Export Markdown
          </button>
          {exporting && exporting !== 'busy' && <p className="form-error">{exporting}</p>}
        </div>
      </section>

      <section className="replay" ref={replayRef} aria-label="Replay">
        <div className="replay__main">
          <div className="replay__screen">
            <div className="replay__bar">
              {drawings.length > 0 && (
                <span className="viewtabs" role="tablist" aria-label="What to replay">
                  <button type="button" role="tab" aria-selected={view === 'code'} onClick={() => setView('code')}>
                    Code
                  </button>
                  <button type="button" role="tab" aria-selected={view === 'board'} data-view="board" onClick={() => (setView('board'), !drawing && seek(drawings[0].ts))}>
                    Whiteboard
                  </button>
                </span>
              )}
              <span>
                {view === 'board' ? 'Whiteboard' : `solution.${room.language === 'python' ? 'py' : 'js'}`} at <strong className="mono">{sinceStart(t, start)}</strong>
              </span>
              <span className="replay__author">{view === 'board' ? (drawing?.author ? `drawn by ${drawing.author}` : 'nothing drawn yet') : frame?.author && frame.author !== 'PairCode' ? `last edit by ${frame.author}` : frame ? 'starter code' : 'empty'}</span>
            </div>
            {view === 'board' ? (
              <div className="board__fit">
                <div className="board__stage">
                  <BoardSvg shapes={drawing?.shapes ?? []} label="Whiteboard replay" />
                </div>
              </div>
            ) : (
              <ReplayEditor text={text} change={change} language={room.language} />
            )}
          </div>
          <div className="transport">
            <button type="button" className="btn btn--accent transport__play" onClick={() => (t >= last ? (setT(first), setPlaying(true)) : setPlaying((p) => !p))} aria-label={playing ? 'Pause replay' : 'Play replay'}>
              {playing ? 'Pause' : t >= last ? 'Replay' : 'Play'}
            </button>
            <div className="transport__track">
              <input
                type="range"
                min={first}
                max={last}
                step={250}
                value={t}
                onChange={(e) => seek(Number(e.target.value))}
                aria-label="Replay position"
                aria-valuetext={sinceStart(t, start)}
              />
              <div className="transport__marks" aria-hidden="true">
                {events.map((e, i) => (
                  <span
                    key={i}
                    className={`mark mark--${e.type} ${e.type === 'run' ? (e.run.passed === e.run.total ? 'is-good' : 'is-bad') : ''}`}
                    style={{ left: pct(e.ts) }}
                  />
                ))}
              </div>
            </div>
            <span className="transport__time mono">
              {sinceStart(t, start)} / {sinceStart(last, start)}
            </span>
            <Segmented label="Replay speed" value={speed} onChange={setSpeed} options={SPEEDS.map((s) => ({ value: s, label: `${s}×` }))} />
          </div>
          <p className="panel-hint">
            {frames.length} versions of the code from {data.updates.length} edits. Ticks on the track mark test runs (green passed, red failed){practice ? '' : ' and notes (amber)'}.
          </p>
        </div>

        <aside className="timeline" aria-label="Timeline">
          <h2>Timeline</h2>
          <ol>
            {events.length === 0 && <li className="empty-hint">No runs{practice ? '' : ' or notes'} in this session.</li>}
            {events.map((e, i) => (
              <li key={i} className={`tl tl--${e.type} ${currentEvent === e ? 'is-current' : ''}`}>
                <button type="button" className="tl__time mono" onClick={() => seek(e.ts)} title="Jump the replay here">
                  {sinceStart(e.ts, start)}
                </button>
                {e.type === 'run' ? (
                  <div className="tl__body">
                    <button type="button" className="tl__run" onClick={() => (seek(e.ts), setOpenRun(openRun === e.run.id ? null : e.run.id))} aria-expanded={openRun === e.run.id}>
                      <span className={e.run.passed === e.run.total ? 'is-good' : 'is-bad'}>
                        {e.run.passed}/{e.run.total}
                      </span>{' '}
                      {e.run.kind === 'submit' ? 'Submit' : 'Samples'} by {e.run.author}
                    </button>
                    {openRun === e.run.id && (
                      <ul className="tl__fails">
                        {e.run.error && <li>{e.run.error}</li>}
                        {e.run.results.filter((r) => !r.passed).length === 0 && <li>Every test passed.</li>}
                        {e.run.results
                          .filter((r) => !r.passed)
                          .slice(0, 6)
                          .map((r) => (
                            <li key={r.id}>
                              <code>{formatCall(fn, r.args)}</code> expected <code>{formatValue(r.expected, 80)}</code>, got <code>{r.error ?? formatValue(r.output, 80)}</code>
                            </li>
                          ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <p className="tl__body tl__note">{e.note.text}</p>
                )}
              </li>
            ))}
          </ol>
        </aside>
      </section>

      <Insights frames={frames} runs={runs} start={start} end={Math.max(last, start + 60_000)} at={t} onSeek={(ts) => (setView('code'), seek(ts))} />

      <div className="report__grid">
        {!practice && (
          <section className="report__card">
            <h2>Scorecard</h2>
            {card ? (
              <>
                <dl className="bars">
                  {SCORE_FIELDS.map((f) => (
                    <div key={f.key} className="bars__row">
                      <dt>{f.label}</dt>
                      <dd>
                        <span className="bars__track">
                          <span className="bars__fill" style={{ width: `${((card[f.key] ?? 0) / 4) * 100}%` }} />
                        </span>
                        <span className="bars__value">{card[f.key] ?? '–'}/4</span>
                      </dd>
                      <dd className="bars__level">{card[f.key] ? f.levels[card[f.key] - 1] : 'Not scored'}</dd>
                    </div>
                  ))}
                </dl>
                {card.summary && <p className="report__summary">{card.summary}</p>}
              </>
            ) : (
              <p className="empty-hint">The interviewer didn't fill in a scorecard.</p>
            )}
          </section>
        )}

        <section className="report__card">
          <h2>Test runs</h2>
          {runs.length === 0 ? (
            <p className="empty-hint">No tests were run.</p>
          ) : (
            <table className="runs-table">
              <thead>
                <tr>
                  <th scope="col">At</th>
                  <th scope="col">What</th>
                  <th scope="col">By</th>
                  <th scope="col" className="num">
                    Passed
                  </th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button type="button" className="link-btn mono" onClick={() => seek(r.ts, true)}>
                        {sinceStart(r.ts, start)}
                      </button>
                    </td>
                    <td>{r.kind === 'submit' ? 'Submit (all tests)' : 'Samples'}</td>
                    <td>{r.author}</td>
                    <td className={`num ${r.passed === r.total ? 'is-good' : 'is-bad'}`}>
                      {r.passed}/{r.total}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {!practice && (
          <section className="report__card">
            <h2>Notes</h2>
            {notes.length === 0 ? (
              <p className="empty-hint">No notes.</p>
            ) : (
              <ol className="report-notes">
                {notes.map((n) => (
                  <li key={n.id}>
                    <button type="button" className="link-btn mono" onClick={() => seek(n.ts, true)} title="Jump the replay to this moment">
                      {sinceStart(n.ts, start)}
                    </button>
                    <p>{n.text}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}

        <section className="report__card">
          <h2>Chat</h2>
          {chat.length === 0 ? (
            <p className="empty-hint">No chat messages.</p>
          ) : (
            <ol className="report-chat">
              {chat.map((m) => (
                <li key={m.id} className={`report-chat__msg report-chat__msg--${m.role}`}>
                  <span className="report-chat__meta">
                    <strong>{m.author}</strong> <time className="mono">{clockTime(m.ts)}</time>
                  </span>
                  <p>{m.text}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
