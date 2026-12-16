import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { forgetRoom, listSavedRooms } from '../lib/storage.js';
import { dateTime, LANGUAGE_LABEL, RECOMMENDATION_LABEL } from '../lib/format.js';
import { Difficulty, Logo, ThemeToggle } from '../components/ui.jsx';
import { SiteFooter } from './Home.jsx';

const STATUS = { waiting: 'Not started', live: 'In progress', ended: 'Finished' };

export default function Dashboard() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('all');

  const load = () => {
    const saved = listSavedRooms();
    if (!saved.length) return setRows([]);
    api('POST', '/rooms/summary', { body: { rooms: saved.map(({ id, key }) => ({ id, key })) } }).then(
      (d) => setRows(d.rooms.map((r) => ({ ...r, key: saved.find((s) => s.id === r.id)?.key }))),
      (e) => setError(e.message),
    );
  };
  useEffect(() => {
    document.title = 'Your sessions | PairCode';
    load();
  }, []);

  const visible = (rows ?? []).filter((r) => !r.error && (filter === 'all' || (filter === 'practice' ? r.mode === 'practice' : r.mode === 'interview')));
  const missing = (rows ?? []).filter((r) => r.error);

  return (
    <div className="site">
      <header className="site-header">
        <Logo />
        <nav>
          <Link to="/">New room</Link>
          <ThemeToggle />
        </nav>
      </header>
      <main className="dashboard">
        <div className="dashboard__head">
          <div>
            <h1>Your sessions</h1>
            <p>Rooms this browser holds the interviewer key for. The keys stay in this browser; nothing is tied to an account.</p>
          </div>
          <div className="dashboard__filters" role="group" aria-label="Filter sessions">
            {['all', 'interview', 'practice'].map((f) => (
              <button key={f} type="button" className={`chip ${filter === f ? 'is-on' : ''}`} onClick={() => setFilter(f)} aria-pressed={filter === f}>
                {f === 'all' ? 'All' : f === 'interview' ? 'Interviews' : 'Practice'}
              </button>
            ))}
          </div>
        </div>
        {error && <p className="form-error">{error}</p>}
        {rows === null && !error && <p className="empty-hint">Loading…</p>}
        {rows?.length === 0 && (
          <div className="empty-state">
            <h2>No sessions yet</h2>
            <p>Rooms you create here, or open with an interviewer link, show up in this list with their status and score.</p>
            <div className="hero__actions">
              <Link className="btn btn--accent" to="/#start">
                Start an interview
              </Link>
              <Link className="btn" to="/demo">
                Look at the demo
              </Link>
            </div>
          </div>
        )}
        {visible.length > 0 && (
          <ul className="sessions">
            {visible.map((r) => (
              <li key={r.id} className={`session session--${r.status}`}>
                <div className="session__main">
                  <div className="session__title">
                    <Link to={`/r/${r.id}`}>{r.title}</Link>
                    <Difficulty level={r.difficulty} />
                    {r.mode === 'practice' && <span className="tag tag--practice">Practice</span>}
                    {r.isDemo && <span className="tag">Demo</span>}
                  </div>
                  <p className="session__meta">
                    {r.mode === 'practice'
                      ? `${r.interviewerName}, practising in ${LANGUAGE_LABEL[r.language]}.`
                      : r.candidateName
                        ? `${r.candidateName} with ${r.interviewerName} in ${LANGUAGE_LABEL[r.language]}.`
                        : `${r.interviewerName} in ${LANGUAGE_LABEL[r.language]}, no candidate joined.`}{' '}
                    Created {dateTime(r.createdAt)}.
                  </p>
                </div>
                <div className="session__stats">
                  <span className={`status status--${r.status}`}>{STATUS[r.status]}</span>
                  <span className="session__stat">{r.bestSubmit ? `Best submit ${r.bestSubmit.passed}/${r.bestSubmit.total}` : `${r.runs} run${r.runs === 1 ? '' : 's'}`}</span>
                  {r.mode === 'interview' && <span className={`session__score rec--${r.recommendation ?? 'none'}`}>{r.score ? `${r.score}/4, ${RECOMMENDATION_LABEL[r.recommendation] ?? 'no call yet'}` : 'Not scored'}</span>}
                </div>
                <div className="session__actions">
                  <Link className="btn btn--small" to={`/r/${r.id}`}>
                    {r.status === 'ended' ? 'View room' : 'Open room'}
                  </Link>
                  <Link className="btn btn--small btn--accent" to={`/r/${r.id}/report`}>
                    Report
                  </Link>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      forgetRoom(r.id);
                      setRows((rs) => rs.filter((x) => x.id !== r.id));
                    }}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {rows?.length > 0 && visible.length === 0 && <p className="empty-hint">Nothing matches this filter.</p>}
        {missing.length > 0 && (
          <p className="panel-hint">
            {missing.length} saved room{missing.length === 1 ? ' is' : 's are'} no longer on this server (demo servers reset when they restart).{' '}
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                missing.forEach((m) => forgetRoom(m.id));
                setRows((rs) => rs.filter((x) => !x.error));
              }}
            >
              Clear them
            </button>
          </p>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
