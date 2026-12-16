import { formatClock, phase as phaseOf, remaining } from '../../../shared/timer.js';
import { useTick } from '../lib/useRoom.js';

const PHASE_LABEL = { idle: 'Not started', running: 'Time left', paused: 'Paused', warning: 'Under 5 minutes', over: 'Time is up' };

export function Timer({ timer, now, canControl, onControl, disabled }) {
  const running = timer?.startedAt != null;
  useTick(500, running);
  if (!timer) return null;
  const t = now();
  const phase = phaseOf(timer, t);
  return (
    <div className={`timer timer--${phase}`}>
      <div className="timer__readout" aria-live="off">
        <span className="timer__digits">{formatClock(remaining(timer, t))}</span>
        <span className="timer__label">{PHASE_LABEL[phase]}</span>
      </div>
      {canControl && (
        <div className="timer__controls">
          {running ? (
            <button type="button" className="btn btn--small" onClick={() => onControl('pause')} disabled={disabled}>
              Pause
            </button>
          ) : (
            <button type="button" className="btn btn--small btn--accent" onClick={() => onControl('start')} disabled={disabled || phase === 'over'}>
              {phase === 'idle' ? 'Start' : 'Resume'}
            </button>
          )}
          <button type="button" className="btn btn--small" onClick={() => onControl('extend', 5)} disabled={disabled} title="Add five minutes">
            +5 min
          </button>
        </div>
      )}
    </div>
  );
}
