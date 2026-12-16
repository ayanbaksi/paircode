import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { Difficulty, Modal, Segmented } from './ui.jsx';

/** Parse test lines like `[1, 2], 3 => 3` (arguments, then =>, then the expected JSON). */
export function parseTests(text) {
  const tests = [];
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
  lines.forEach((line, i) => {
    const split = line.lastIndexOf('=>');
    if (split < 0) throw new Error(`Line ${i + 1}: use "arguments => expected"`);
    const argsText = line.slice(0, split).trim();
    const expectedText = line.slice(split + 2).trim();
    let args;
    let expected;
    try {
      args = JSON.parse(`[${argsText}]`);
    } catch {
      throw new Error(`Line ${i + 1}: the arguments are not valid JSON`);
    }
    try {
      expected = JSON.parse(expectedText);
    } catch {
      throw new Error(`Line ${i + 1}: the expected value is not valid JSON`);
    }
    tests.push({ args, expected });
  });
  return tests;
}

const CUSTOM_START = {
  title: '',
  difficulty: 'medium',
  functionName: 'solve',
  params: 'nums, target',
  statement: 'Describe the task here. Markdown works: `code`, **bold**, lists and fenced code blocks.',
  samples: '[2, 7, 11, 15], 9 => [0, 1]',
  hidden: '[3, 3], 6 => [0, 1]',
};

export function ProblemDialog({ current, language: currentLanguage, onPick, onClose }) {
  const [tab, setTab] = useState('bank');
  const [problems, setProblems] = useState([]);
  const [chosen, setChosen] = useState(current?.custom ? null : current?.id);
  const [language, setLanguage] = useState(currentLanguage);
  const [custom, setCustom] = useState(CUSTOM_START);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('GET', '/problems').then((d) => setProblems(d.problems), (e) => setError(e.message));
  }, []);

  const preview = useMemo(() => {
    try {
      return { samples: parseTests(custom.samples), hidden: parseTests(custom.hidden), error: null };
    } catch (err) {
      return { error: err.message };
    }
  }, [custom.samples, custom.hidden]);

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      if (tab === 'bank') {
        if (!chosen) throw new Error('Pick a problem');
        await onPick({ problemId: chosen, language });
      } else {
        if (preview.error) throw new Error(preview.error);
        await onPick({ customProblem: { ...custom, samples: preview.samples, hidden: preview.hidden }, language });
      }
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const field = (k) => ({ value: custom[k], onChange: (e) => setCustom((c) => ({ ...c, [k]: e.target.value })) });

  return (
    <Modal title="Change problem" onClose={onClose} wide>
      <div className="dialog-tabs">
        <Segmented
          label="Problem source"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'bank', label: 'Problem bank' },
            { value: 'custom', label: 'Write your own' },
          ]}
        />
        <Segmented
          label="Language"
          value={language}
          onChange={setLanguage}
          options={[
            { value: 'javascript', label: 'JavaScript' },
            { value: 'python', label: 'Python' },
          ]}
        />
      </div>
      {tab === 'bank' ? (
        <ul className="pick-list" role="listbox" aria-label="Problems">
          {problems.map((p) => (
            <li key={p.id}>
              <button type="button" role="option" aria-selected={chosen === p.id} className={chosen === p.id ? 'is-on' : ''} onClick={() => setChosen(p.id)}>
                <span className="pick-list__title">{p.title}</span>
                <Difficulty level={p.difficulty} />
                <span className="pick-list__summary">{p.summary}</span>
                <span className="pick-list__meta">
                  about {p.minutes} min, {p.samples} samples and {p.hidden} hidden tests
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="custom-form">
          <div className="form-grid">
            <label className="field">
              <span>Title</span>
              <input {...field('title')} maxLength={80} placeholder="Pair Sum" />
            </label>
            <label className="field">
              <span>Difficulty</span>
              <select {...field('difficulty')}>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </label>
            <label className="field">
              <span>Function name</span>
              <input {...field('functionName')} maxLength={60} spellCheck={false} />
            </label>
            <label className="field">
              <span>Parameters, comma separated</span>
              <input {...field('params')} maxLength={200} spellCheck={false} />
            </label>
          </div>
          <label className="field">
            <span>Statement (Markdown)</span>
            <textarea {...field('statement')} rows={6} maxLength={8000} />
          </label>
          <div className="form-grid">
            <label className="field">
              <span>Sample tests, one per line: arguments =&gt; expected</span>
              <textarea {...field('samples')} rows={4} spellCheck={false} className="mono" />
            </label>
            <label className="field">
              <span>Hidden tests (only you see these)</span>
              <textarea {...field('hidden')} rows={4} spellCheck={false} className="mono" />
            </label>
          </div>
          <p className={`panel-hint ${preview.error ? 'is-bad' : ''}`}>
            {preview.error ?? `${preview.samples.length} sample and ${preview.hidden.length} hidden tests. Starter code for both languages is generated from the function name and parameters.`}
          </p>
        </div>
      )}
      {error && <p className="form-error">{error}</p>}
      <footer className="modal__foot">
        <p className="panel-hint">Switching replaces the code in the editor with the new starter code for everyone.</p>
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn--accent" onClick={submit} disabled={busy}>
          {busy ? 'Switching…' : 'Switch problem'}
        </button>
      </footer>
    </Modal>
  );
}
