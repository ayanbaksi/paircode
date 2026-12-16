import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../components/ui.jsx';

export default function NotFound({ what = 'page' }) {
  useEffect(() => {
    document.title = 'Not found | PairCode';
  }, []);
  return (
    <div className="screen">
      <Logo />
      <div className="screen__body notfound">
        <p className="notfound__code mono">404</p>
        <h1>{what === 'room' ? 'No room at this link' : 'This page does not exist'}</h1>
        <p>{what === 'room' ? 'Check that the link was copied in full. Rooms on the public demo server are cleared when it restarts.' : 'The address may be mistyped, or the page has moved.'}</p>
        <div className="hero__actions">
          <Link className="btn btn--accent" to="/">
            Go to the start page
          </Link>
          <Link className="btn" to="/dashboard">
            Your sessions
          </Link>
        </div>
      </div>
    </div>
  );
}
