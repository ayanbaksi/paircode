import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { getName, saveRoom, setName } from '../lib/storage.js';
import { CopyField, Difficulty, Logo, Segmented, ThemeToggle } from '../components/ui.jsx';
import { HeroDuet } from '../components/HeroDuet.jsx';

const DURATIONS = [30, 45, 60, 90];

function ProblemSelect({ problems, value, onChange, id }) {
  const groups = ['easy', 'medium', 'hard'];
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {groups.map((g) => (
        <optgroup key={g} label={g[0].toUpperCase() + g.slice(1)}>
          {problems
            .filter((p) => p.difficulty === g)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

function SiteHeader() {
  return (
    <header className="site-header">
      <Logo />
      <nav>
        <Link to="/dashboard">Your sessions</Link>
        <Link to="/demo">Live demo</Link>
        <a href="https://github.com/ayanbaksi/paircode" target="_blank" rel="noopener noreferrer">
          Source
        </a>
        <ThemeToggle />
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <p>
        PairCode is open source under the MIT license. Built by Ayan Baksi.{' '}
        <a href="https://github.com/ayanbaksi/paircode" target="_blank" rel="noopener noreferrer">
          github.com/ayanbaksi/paircode
        </a>
      </p>
      <p>
        <Link to="/dashboard">Your sessions</Link>
      </p>
    </footer>
  );
}

export default function Home() {
  const navigate = useNavigate();
  const [problems, setProblems] = useState([]);
  const [form, setForm] = useState({ interviewerName: getName(), problemId: 'studio-bookings', language: 'javascript', durationMinutes: 45 });
  const [practice, setPractice] = useState({ name: getName(), problemId: 'quiet-streak', language: 'python' });
  const [created, setCreated] = useState(null);
  const [error, setError] = useState({});
  const [busy, setBusy] = useState(null);
  const [demo, setDemo] = useState(null);

  useEffect(() => {
    document.title = 'PairCode: live coding interview rooms';
    api('GET', '/problems').then((d) => setProblems(d.problems), () => {});
    api('GET', '/demo').then(setDemo, () => {});
  }, []);

  const chosen = useMemo(() => problems.find((p) => p.id === form.problemId), [problems, form.problemId]);

  const create = async (e) => {
    e.preventDefault();
    setBusy('interview');
    setError({});
    try {
      const res = await api('POST', '/rooms', { body: { ...form, mode: 'interview' } });
      setName(form.interviewerName.trim());
      saveRoom({ id: res.id, key: res.key, mode: 'interview', title: chosen?.title, createdAt: Date.now() });
      setCreated(res);
    } catch (err) {
      setError({ interview: err.message });
    } finally {
      setBusy(null);
    }
  };

  const startPractice = async (e) => {
    e.preventDefault();
    setBusy('practice');
    setError({});
    try {
      const res = await api('POST', '/rooms', { body: { mode: 'practice', name: practice.name, problemId: practice.problemId, language: practice.language, durationMinutes: 45 } });
      setName(practice.name.trim());
      saveRoom({ id: res.id, key: res.key, mode: 'practice', createdAt: Date.now() });
      navigate(res.links.interviewer);
    } catch (err) {
      setError({ practice: err.message });
      setBusy(null);
    }
  };

  const origin = window.location.origin;

  return (
    <div className="site">
      <SiteHeader />
      <section className="hero">
        <div className="hero__copy">
          <h1>Interview in the same file.</h1>
          <p className="hero__lede">
            PairCode is a live room for coding interviews and pair practice. You and the candidate edit one file with both cursors on screen, run the tests, talk in the side chat and keep an eye on the clock. Afterwards
            you get a report that replays how the code was written.
          </p>
          <div className="hero__actions">
            <a className="btn btn--accent btn--big" href="#start">
              Start an interview
            </a>
            <a className="btn btn--big" href="#practice">
              Practice alone
            </a>
            {demo?.enabled && (
              <Link className="btn btn--big btn--ghost" to="/demo">
                Watch the live demo
              </Link>
            )}
          </div>
        </div>
        <HeroDuet />
      </section>

      <section className="start" id="start">
        <div className="start__form panel">
          <h2>Set up an interview</h2>
          {created ? (
            <div className="created">
              <p className="created__lead">Your room is ready. Send the candidate link, then open the room yourself.</p>
              <CopyField label="Candidate link" value={origin + created.links.candidate} hint="Opens the editor, tests, chat and timer. No notes or hidden tests." />
              <CopyField label="Interviewer link (keep it private)" value={origin + created.links.interviewer} hint="This browser remembers it. It also shows up under Your sessions." />
              <div className="created__actions">
                <button type="button" className="btn btn--accent btn--big" onClick={() => navigate(created.links.interviewer)}>
                  Open the room
                </button>
                <button type="button" className="btn btn--ghost" onClick={() => setCreated(null)}>
                  Set up another
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={create} className="form-stack">
              <label className="field">
                <span>Your name</span>
                <input value={form.interviewerName} onChange={(e) => setForm({ ...form, interviewerName: e.target.value })} maxLength={40} required autoComplete="name" placeholder="How the candidate will see you" />
              </label>
              <div className="field">
                <label htmlFor="problem">Problem</label>
                <ProblemSelect id="problem" problems={problems} value={form.problemId} onChange={(problemId) => setForm({ ...form, problemId })} />
                {chosen && (
                  <p className="field__note">
                    <Difficulty level={chosen.difficulty} /> {chosen.summary} You can switch problems, or write your own, from inside the room.
                  </p>
                )}
              </div>
              <div className="form-row">
                <div className="field">
                  <span className="field__label">Language</span>
                  <Segmented
                    label="Language"
                    value={form.language}
                    onChange={(language) => setForm({ ...form, language })}
                    options={[
                      { value: 'javascript', label: 'JavaScript' },
                      { value: 'python', label: 'Python' },
                    ]}
                  />
                </div>
                <div className="field">
                  <span className="field__label">Length</span>
                  <Segmented label="Length in minutes" value={form.durationMinutes} onChange={(durationMinutes) => setForm({ ...form, durationMinutes })} options={DURATIONS.map((d) => ({ value: d, label: `${d} min` }))} />
                </div>
              </div>
              {error.interview && <p className="form-error">{error.interview}</p>}
              <button type="submit" className="btn btn--accent btn--big" disabled={busy === 'interview' || !form.interviewerName.trim()}>
                {busy === 'interview' ? 'Creating…' : 'Create the room'}
              </button>
            </form>
          )}
        </div>
        <div className="seats">
          <div className="seat seat--both">
            <h3>You both get</h3>
            <ul>
              <li>One shared editor with live cursors, names and selections</li>
              <li>Sample tests that run in the browser, results shown to both</li>
              <li>Chat with timestamps, and a countdown that stays in sync</li>
            </ul>
          </div>
          <div className="seat seat--int">
            <h3>Only you get</h3>
            <ul>
              <li>Hidden tests, their inputs and the reference solution</li>
              <li>Private notes stamped with the session time</li>
              <li>A scorecard with a hire recommendation</li>
              <li>The report: replay, run history, notes and chat, exportable as Markdown</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="practice" id="practice">
        <div>
          <h2>Practice alone</h2>
          <p>Same room, no interviewer. Pick a problem, write it, run the samples and submit against the hidden tests. When you finish, you get the replay of your own session.</p>
        </div>
        <form onSubmit={startPractice} className="practice__form">
          <label className="field">
            <span>Name</span>
            <input value={practice.name} onChange={(e) => setPractice({ ...practice, name: e.target.value })} maxLength={40} required placeholder="Your name" />
          </label>
          <div className="field">
            <label htmlFor="practice-problem">Problem</label>
            <ProblemSelect id="practice-problem" problems={problems} value={practice.problemId} onChange={(problemId) => setPractice({ ...practice, problemId })} />
          </div>
          <div className="field">
            <span className="field__label">Language</span>
            <Segmented
              label="Practice language"
              value={practice.language}
              onChange={(language) => setPractice({ ...practice, language })}
              options={[
                { value: 'javascript', label: 'JavaScript' },
                { value: 'python', label: 'Python' },
              ]}
            />
          </div>
          {error.practice && <p className="form-error">{error.practice}</p>}
          <button type="submit" className="btn btn--big" disabled={busy === 'practice' || !practice.name.trim()}>
            {busy === 'practice' ? 'Opening…' : 'Start practising'}
          </button>
        </form>
      </section>

      <section className="steps">
        <h2>How a session runs</h2>
        <ol>
          <li>
            <h3>Create a room</h3>
            <p>Pick a problem from the bank or write your own with sample and hidden tests.</p>
          </li>
          <li>
            <h3>Share the candidate link</h3>
            <p>The candidate opens it in any browser and types their name. No account, nothing to install.</p>
          </li>
          <li>
            <h3>Code together</h3>
            <p>Both of you edit live. Run the samples, submit against hidden tests, chat, and take notes as you go.</p>
          </li>
          <li>
            <h3>Review the replay</h3>
            <p>Scrub through the session to see how the solution grew, jump to any note, and export the report.</p>
          </li>
        </ol>
      </section>

      <section className="bank">
        <h2>The problem bank</h2>
        <p className="bank__lede">Ten original problems, each with starter code in JavaScript and Python, sample and hidden tests, and a reference solution that the test suite checks against every test.</p>
        <table className="bank__table">
          <thead>
            <tr>
              <th scope="col">Problem</th>
              <th scope="col">Level</th>
              <th scope="col">Topics</th>
              <th scope="col" className="num">
                Tests
              </th>
            </tr>
          </thead>
          <tbody>
            {problems.map((p) => (
              <tr key={p.id}>
                <td>
                  <strong>{p.title}</strong>
                  <span>{p.summary}</span>
                </td>
                <td>
                  <Difficulty level={p.difficulty} />
                </td>
                <td className="bank__tags">{p.tags.join(', ')}</td>
                <td className="num">
                  {p.samples} + {p.hidden}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <SiteFooter />
    </div>
  );
}
