import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getTheme, setTheme } from '../lib/storage.js';
import { DIFFICULTY_LABEL } from '../lib/format.js';

export function Logo({ to = '/' }) {
  return (
    <Link to={to} className="logo" aria-label="PairCode home">
      <svg viewBox="0 0 64 64" width="26" height="26" aria-hidden="true">
        <rect x="9" y="8" width="9" height="48" rx="4.5" fill="var(--int)" />
        <rect x="46" y="8" width="9" height="48" rx="4.5" fill="var(--cand)" />
        <rect x="9" y="8" width="26" height="9" rx="4.5" fill="var(--int)" />
        <rect x="29" y="47" width="26" height="9" rx="4.5" fill="var(--cand)" />
      </svg>
      <span>PairCode</span>
    </Link>
  );
}

export function ThemeToggle() {
  const [theme, set] = useState(getTheme);
  const next = theme === 'dark' ? 'light' : 'dark';
  useEffect(() => {
    const on = () => set(getTheme());
    window.addEventListener('paircode:theme', on);
    return () => window.removeEventListener('paircode:theme', on);
  }, []);
  return (
    <button
      type="button"
      className="icon-btn"
      onClick={() => {
        setTheme(next);
        set(next);
      }}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      {theme === 'dark' ? (
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );
}

export const Difficulty = ({ level }) => <span className={`difficulty difficulty--${level}`}>{DIFFICULTY_LABEL[level] ?? level}</span>;

export function Modal({ title, onClose, children, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.querySelector('input, textarea, select, button')?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal--wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header className="modal__head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </header>
        <div className="modal__body">{children}</div>
      </div>
    </div>
  );
}

export function CopyField({ label, value, hint }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const t = Object.assign(document.createElement('textarea'), { value });
      document.body.append(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="copy-field">
      <span className="copy-field__label">{label}</span>
      <div className="copy-field__row">
        <input readOnly value={value} onFocus={(e) => e.target.select()} aria-label={label} />
        <button type="button" className="btn btn--small" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {hint && <span className="copy-field__hint">{hint}</span>}
    </div>
  );
}

export function Toast({ notice, onDone }) {
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(onDone, 5000);
    return () => clearTimeout(t);
  }, [notice, onDone]);
  if (!notice) return null;
  return (
    <div className="toast" role="status">
      {notice.text}
      <button type="button" className="toast__close" onClick={onDone} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}

export function Segmented({ value, options, onChange, label, disabled }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={value === o.value ? 'is-on' : ''}
          onClick={() => onChange(o.value)}
          disabled={disabled}
          title={o.title}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const Kbd = ({ children }) => <kbd className="kbd">{children}</kbd>;

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD = isMac ? '⌘' : 'Ctrl';
