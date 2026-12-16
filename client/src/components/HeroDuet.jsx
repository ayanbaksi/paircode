import { useEffect, useState } from 'react';

// A scripted miniature of a room: the candidate types, the interviewer leaves a question
// in the code, the samples pass. It loops, and holds still for reduced-motion users.
const HEAD = 'function nextTallerDistance(heights) {\n';
const BODY = `  const result = new Array(heights.length).fill(0);
  const waiting = [];
  for (let i = 0; i < heights.length; i++) {
    while (waiting.length && heights[waiting.at(-1)] < heights[i]) {
      const j = waiting.pop();
      result[j] = i - j;
    }
    waiting.push(i);
  }
  return result;`;
const NOTE = '// Maya: what about towers of equal height?';
const SPLIT = BODY.indexOf('    while');

const STEPS = [];
for (let i = 0; i <= SPLIT; i += 2) STEPS.push({ leo: i, maya: 0 });
for (let i = 0; i <= NOTE.length; i += 2) STEPS.push({ leo: SPLIT, maya: i });
for (let i = SPLIT; i <= BODY.length; i += 2) STEPS.push({ leo: i, maya: NOTE.length });
const LAST = { leo: BODY.length, maya: NOTE.length };
for (let k = 0; k < 40; k++) STEPS.push({ ...LAST, done: true });

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function Caret({ who, name }) {
  return (
    <span className={`duet__caret duet__caret--${who}`} aria-hidden="true">
      <span className="duet__flag">{name}</span>
    </span>
  );
}

export function HeroDuet() {
  const [i, setI] = useState(() => (reduced() ? STEPS.length - 1 : 0));
  useEffect(() => {
    if (reduced()) return undefined;
    const t = setInterval(() => setI((n) => (n + 1) % STEPS.length), 70);
    return () => clearInterval(t);
  }, []);
  const s = STEPS[i];
  const note = NOTE.slice(0, Math.min(s.maya, NOTE.length));
  const body = BODY.slice(0, Math.min(s.leo, BODY.length));
  const lineCount = (note ? 1 : 0) + 1 + body.split('\n').length + 1;
  return (
    <figure className="duet" aria-label="Two people editing the same function in a PairCode room">
      <div className="duet__bar">
        <span className="duet__file">solution.js</span>
        <span className="duet__people">
          <span className="duet__who duet__who--int">Maya, interviewer</span>
          <span className="duet__who duet__who--cand">Leo, candidate</span>
        </span>
      </div>
      <div className="duet__code">
        <ol className="duet__gutter" aria-hidden="true">
          {Array.from({ length: Math.max(lineCount, 14) }, (_, k) => (
            <li key={k}>{k + 1}</li>
          ))}
        </ol>
        <pre>
          {(note || s.maya > 0) && (
            <span className="duet__note">
              {note}
              {s.maya < NOTE.length + 1 && !s.done && <Caret who="int" name="Maya" />}
              {'\n'}
            </span>
          )}
          {HEAD}
          {body}
          {!s.done && <Caret who="cand" name="Leo" />}
          {'\n}'}
        </pre>
      </div>
      <figcaption className={`duet__tests ${s.done ? 'is-done' : ''}`}>
        {s.done ? (
          <>
            <span className="duet__pass">2 of 2 samples passed</span>
            <span>Leo ran the samples, 3 ms</span>
          </>
        ) : (
          <span>Both cursors are live. Edits merge as you type.</span>
        )}
      </figcaption>
    </figure>
  );
}
