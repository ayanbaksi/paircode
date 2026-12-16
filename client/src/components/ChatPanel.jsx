import { useEffect, useRef, useState } from 'react';
import { clockTime } from '../lib/format.js';

export function ChatPanel({ messages, myName, onSend, disabled }) {
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const list = useRef(null);
  const stick = useRef(true);

  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = async () => {
    const t = text.trim();
    if (!t) return;
    try {
      setError(null);
      await onSend(t);
      setText('');
      stick.current = true;
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="chat">
      <ol
        className="chat__list"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {messages.length === 0 && <li className="empty-hint">Messages and room events show up here.</li>}
        {messages.map((m) =>
          m.kind === 'system' ? (
            <li key={m.id} className="chat__system">
              <span>{m.text}</span>
              <time dateTime={new Date(m.ts).toISOString()}>{clockTime(m.ts)}</time>
            </li>
          ) : (
            <li key={m.id} className={`chat__msg chat__msg--${m.role} ${m.author === myName ? 'chat__msg--mine' : ''}`}>
              <div className="chat__meta">
                <span className="chat__author">{m.author}</span>
                <time dateTime={new Date(m.ts).toISOString()}>{clockTime(m.ts)}</time>
              </div>
              <p className="chat__text">{m.text}</p>
            </li>
          ),
        )}
      </ol>
      <form
        className="chat__form"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {error && <p className="form-error">{error}</p>}
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={disabled ? 'Reconnecting…' : 'Message the room'}
          rows={2}
          maxLength={1000}
          aria-label="Chat message"
          disabled={disabled}
        />
        <button type="submit" className="btn btn--small" disabled={disabled || !text.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}
