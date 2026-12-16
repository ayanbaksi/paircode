import { useEffect, useRef, useState } from 'react';
import { RECOMMENDATION_LABEL, SCORE_FIELDS } from '../lib/format.js';

const EMPTY = { problemSolving: null, codeQuality: null, communication: null, testing: null, recommendation: null, summary: '' };
const RECS = ['strong_no', 'no', 'yes', 'strong_yes'];

/** The rubric. Changes save on their own a moment after the last edit. */
export function ScorecardPanel({ scorecard, onSave, disabled }) {
  const [card, setCard] = useState(() => ({ ...EMPTY, ...(scorecard ?? {}) }));
  const [status, setStatus] = useState(scorecard ? 'saved' : 'idle');
  const timer = useRef(null);
  const dirty = useRef(false);

  useEffect(() => {
    if (!dirty.current && scorecard) setCard({ ...EMPTY, ...scorecard });
  }, [scorecard]);

  const update = (patch) => {
    const next = { ...card, ...patch };
    setCard(next);
    dirty.current = true;
    setStatus('pending');
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        setStatus('saving');
        const { problemSolving, codeQuality, communication, testing, recommendation, summary } = next;
        await onSave({ problemSolving, codeQuality, communication, testing, recommendation, summary });
        dirty.current = false;
        setStatus('saved');
      } catch (err) {
        setStatus(`error:${err.message}`);
      }
    }, 700);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const scores = SCORE_FIELDS.map((f) => card[f.key]).filter(Boolean);
  const avg = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : '–';

  return (
    <div className="scorecard">
      <div className="scorecard__summary">
        <div>
          <span className="scorecard__avg">{avg}</span>
          <span className="scorecard__avg-label">average of 4</span>
        </div>
        <span className={`save-state save-state--${status.split(':')[0]}`}>
          {status === 'saved' ? 'Saved' : status === 'saving' ? 'Saving…' : status === 'pending' ? 'Unsaved changes' : status.startsWith('error') ? status.slice(6) : 'Not scored yet'}
        </span>
      </div>
      {SCORE_FIELDS.map((f) => (
        <fieldset key={f.key} className="rubric" disabled={disabled}>
          <legend>{f.label}</legend>
          <div className="rubric__scale">
            {[1, 2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                className={card[f.key] === n ? 'is-on' : ''}
                aria-pressed={card[f.key] === n}
                onClick={() => update({ [f.key]: card[f.key] === n ? null : n })}
                title={f.levels[n - 1]}
              >
                {n}
              </button>
            ))}
          </div>
          <p className="rubric__level">{card[f.key] ? f.levels[card[f.key] - 1] : 'Pick 1 to 4'}</p>
        </fieldset>
      ))}
      <fieldset className="rubric rubric--rec" disabled={disabled}>
        <legend>Recommendation</legend>
        <div className="rec-options">
          {RECS.map((r) => (
            <button key={r} type="button" className={`rec rec--${r} ${card.recommendation === r ? 'is-on' : ''}`} aria-pressed={card.recommendation === r} onClick={() => update({ recommendation: card.recommendation === r ? null : r })}>
              {RECOMMENDATION_LABEL[r]}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="field">
        <span>Summary</span>
        <textarea rows={4} maxLength={2000} value={card.summary ?? ''} onChange={(e) => update({ summary: e.target.value })} placeholder="What should the hiring team know?" disabled={disabled} />
      </label>
    </div>
  );
}
