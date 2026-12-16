import { useEffect, useRef } from 'react';
import { EditorView, keymap } from '@codemirror/view';
import { Compartment, EditorState, Prec } from '@codemirror/state';
import * as Y from 'yjs';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import { baseExtensions, indentFor, languageSupport } from './setup.js';

/** The shared editor: CodeMirror bound to the room's Y.Text and awareness. */
export function CodeEditor({ client, language, readOnly, onRun, onSubmit }) {
  const host = useRef(null);
  const view = useRef(null);
  const langSlot = useRef(new Compartment());
  const roSlot = useRef(new Compartment());
  const handlers = useRef({ onRun, onSubmit });
  handlers.current = { onRun, onSubmit };

  useEffect(() => {
    const undoManager = new Y.UndoManager(client.text);
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: client.text.toString(),
        extensions: [
          Prec.highest(
            keymap.of([
              { key: 'Mod-Enter', run: () => (handlers.current.onRun?.(), true) },
              { key: 'Mod-Shift-Enter', run: () => (handlers.current.onSubmit?.(), true) },
            ]),
          ),
          keymap.of(yUndoManagerKeymap),
          ...baseExtensions,
          langSlot.current.of([languageSupport(language), indentFor(language)]),
          roSlot.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
          yCollab(client.text, client.awareness, { undoManager }),
          EditorView.contentAttributes.of({ 'aria-label': 'Shared code editor' }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      undoManager.destroy();
      view.current = null;
    };
    // The editor is created once per room client; language and read-only are reconfigured below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  useEffect(() => {
    view.current?.dispatch({ effects: langSlot.current.reconfigure([languageSupport(language), indentFor(language)]) });
  }, [language]);

  useEffect(() => {
    view.current?.dispatch({ effects: roSlot.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) });
  }, [readOnly]);

  return <div className="code-editor" ref={host} />;
}
