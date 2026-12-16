import { useState } from 'react';
import { clockTime, sinceStart } from '../lib/format.js';

export function NotesPanel({ notes, startedAt, onAdd, onDelete, disabled }) {
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const add = async () => {
    const t = text.trim();
    if (!t) return;
    try {
      setError(null);
      await onAdd(t);
      setText('');
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <div className="notes">
      <p className="panel-hint">Only interviewers see these. Each note is stamped with the session time, so you can jump to that moment in the replay.</p>
      <form
        className="notes__form"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              add();
            }
          }}
          rows={3}
          maxLength={2000}
          placeholder="Asked about edge cases before coding…"
          aria-label="New note"
          disabled={disabled}
        />
        {error && <p className="form-error">{error}</p>}
        <button type="submit" className="btn btn--small btn--accent" disabled={disabled || !text.trim()}>
          Add note
        </button>
      </form>
      <ol className="notes__list">
        {notes.length === 0 && <li className="empty-hint">No notes yet.</li>}
        {[...notes].reverse().map((n) => (
          <li key={n.id} className="note">
            <div className="note__meta">
              <span className="note__at" title={clockTime(n.ts)}>
                {startedAt ? sinceStart(n.ts, startedAt) : clockTime(n.ts)}
              </span>
              <button type="button" className="link-btn" onClick={() => onDelete(n.id)} disabled={disabled} aria-label="Delete note">
                Delete
              </button>
            </div>
            <p>{n.text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
