import { useEffect, useRef } from 'react';
import { EditorView, Decoration } from '@codemirror/view';
import { EditorState, StateEffect, StateField, Compartment } from '@codemirror/state';
import { baseExtensions, languageSupport } from './setup.js';

const setChange = StateEffect.define();
const changeField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(setChange)) {
        const { from, to } = e.value;
        return to > from ? Decoration.set([Decoration.mark({ class: 'cm-replay-change' }).range(from, to)]) : Decoration.none;
      }
    }
    return tr.docChanged ? deco.map(tr.changes) : deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** A read-only editor that shows one replay frame and highlights what just changed. */
export function ReplayEditor({ text, change, language }) {
  const host = useRef(null);
  const view = useRef(null);
  const lang = useRef(new Compartment());

  useEffect(() => {
    view.current = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: text,
        extensions: [...baseExtensions, lang.current.of(languageSupport(language)), EditorState.readOnly.of(true), EditorView.editable.of(false), changeField],
      }),
    });
    return () => view.current.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    view.current?.dispatch({ effects: lang.current.reconfigure(languageSupport(language)) });
  }, [language]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const current = v.state.doc.toString();
    const effects = [setChange.of(change ?? { from: 0, to: 0 })];
    if (current !== text) v.dispatch({ changes: { from: 0, to: current.length, insert: text }, effects });
    else v.dispatch({ effects });
    if (change && change.to > change.from) {
      v.dispatch({ effects: EditorView.scrollIntoView(Math.min(change.from, text.length), { y: 'center' }) });
    }
  }, [text, change]);

  return <div className="code-editor code-editor--replay" ref={host} />;
}
