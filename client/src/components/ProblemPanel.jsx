import { useState } from 'react';
import { Markdown } from '../lib/markdown.jsx';
import { formatCall, formatValue } from '../../../shared/judge.js';
import { Difficulty } from './ui.jsx';

function TestList({ cases, fn, label }) {
  return (
    <ol className="test-list">
      {cases.map((c, i) => (
        <li key={c.id}>
          <span className="test-list__label">
            {label} {i + 1}
          </span>
          <code>{formatCall(fn, c.args)}</code>
          <span className="test-list__arrow" aria-label="returns">
            returns
          </span>
          <code>{formatValue(c.expected)}</code>
        </li>
      ))}
    </ol>
  );
}

export function ProblemPanel({ room, role, onChangeProblem, canChange }) {
  const [showSolution, setShowSolution] = useState(false);
  const p = room.problem;
  const fn = p.functionName[room.language];
  const isInt = role === 'interviewer';
  return (
    <article className="problem">
      <header className="problem__head">
        <div className="problem__title-row">
          <h1>{p.title}</h1>
          <Difficulty level={p.difficulty} />
        </div>
        {p.tags?.length > 0 && (
          <ul className="tags">
            {p.tags.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}
        {canChange && (
          <button type="button" className="btn btn--small problem__change" onClick={onChangeProblem}>
            Change problem
          </button>
        )}
      </header>
      <Markdown source={p.statement} />
      <section className="problem__tests">
        <h2>Sample tests</h2>
        <p className="panel-hint">
          Write <code>{fn}</code>. <strong>Run</strong> checks these samples; <strong>Submit</strong> also runs {p.hiddenCount} hidden test{p.hiddenCount === 1 ? '' : 's'}.
        </p>
        <TestList cases={p.samples} fn={fn} label="Sample" />
      </section>
      {isInt && p.hidden && (
        <section className="problem__tests problem__tests--private">
          <h2>Hidden tests</h2>
          <p className="panel-hint">Only interviewers see these inputs and answers. The candidate sees pass or fail.</p>
          <TestList cases={p.hidden} fn={fn} label="Hidden" />
        </section>
      )}
      {isInt && p.solution && room.mode === 'interview' && (
        <section className="problem__solution">
          <button type="button" className="link-btn" onClick={() => setShowSolution((v) => !v)} aria-expanded={showSolution}>
            {showSolution ? 'Hide the reference solution' : 'Show the reference solution'}
          </button>
          {showSolution && <pre className="code-block">{p.solution[room.language]}</pre>}
        </section>
      )}
    </article>
  );
}
