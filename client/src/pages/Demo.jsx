import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { Logo, ThemeToggle } from '../components/ui.jsx';
import { SiteFooter } from './Home.jsx';

export default function Demo() {
  const [demo, setDemo] = useState(null);
  useEffect(() => {
    document.title = 'Live demo | PairCode';
    api('GET', '/demo').then(setDemo, () => setDemo({ enabled: false }));
  }, []);
  return (
    <div className="site">
      <header className="site-header">
        <Logo />
        <nav>
          <Link to="/dashboard">Your sessions</Link>
          <ThemeToggle />
        </nav>
      </header>
      <main className="demo">
        <h1>The live demo</h1>
        {!demo ? (
          <p className="empty-hint">Loading…</p>
        ) : !demo.enabled ? (
          <p>The demo isn't running on this server. Start the server with <code>DEMO=1</code> to get a live room with a bot candidate and a finished session to review.</p>
        ) : (
          <>
            <p className="demo__lede">
              A bot candidate called Leo is solving Signal Towers right now: typing, running the samples, switching to a faster approach and submitting, then starting over. Open the room from either seat, or skip to a
              finished interview's report.
            </p>
            <ul className="demo__doors">
              <li>
                <h2>Sit with the candidate</h2>
                <p>The candidate's view: the problem, the shared editor with Leo's cursor, sample tests, chat and the timer.</p>
                <Link className="btn btn--big" to={demo.live.candidate}>
                  Join as a candidate
                </Link>
              </li>
              <li className="demo__door--int">
                <h2>Sit with the interviewer</h2>
                <p>Everything above, plus hidden tests, the reference solution, private notes and the scorecard. Demo key: <code>{demo.key}</code>.</p>
                <Link className="btn btn--accent btn--big" to={demo.live.interviewer}>
                  Open as the interviewer
                </Link>
              </li>
              <li>
                <h2>Review a finished interview</h2>
                <p>A 37-minute session on Studio Bookings: replay the code, see the failed runs, jump to the interviewer's notes.</p>
                <Link className="btn btn--big" to={demo.finished.report}>
                  Open the report
                </Link>
              </li>
            </ul>
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
