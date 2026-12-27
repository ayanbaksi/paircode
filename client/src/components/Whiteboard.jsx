// The shared whiteboard: boxes, data stores, arrows that stay attached, freehand and text.
// Changes go into the room's Yjs document, so both people draw at once and the report can
// replay it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { BOARD_FIELD, BOARD_H, BOARD_W, readBoard, shapeAt, starterDiagram } from '../../../shared/board.js';
import { BoardSvg } from './BoardSvg.jsx';

const TOOLS = [
  { id: 'move', label: 'Move', key: 'v', d: 'M5 3l14 8-6 1.6L10 19 5 3Z' },
  { id: 'box', label: 'Box', key: 'b', d: 'M4 6h16v12H4z' },
  { id: 'store', label: 'Data store', key: 'd', d: 'M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3Zm0 0v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6' },
  { id: 'arrow', label: 'Arrow', key: 'a', d: 'M4 20 20 4m0 0h-9m9 0v9' },
  { id: 'text', label: 'Text', key: 't', d: 'M5 6V4h14v2M12 4v16m-3 0h6' },
  { id: 'pen', label: 'Draw', key: 'p', d: 'M4 20l1-5L16 4l4 4L9 19l-5 1Z' },
];
const SIZE = { box: [170, 74], store: [170, 80], text: [190, 40] };
const newId = () => `s${crypto.getRandomValues(new Uint32Array(2)).join('')}`.slice(0, 18);

export default function Whiteboard({ client, readOnly, seat }) {
  const map = useMemo(() => client.doc.getMap(BOARD_FIELD), [client]);
  const undo = useMemo(() => new Y.UndoManager(map, { trackedOrigins: new Set(['board']), captureTimeout: 400 }), [map]);
  const [shapes, setShapes] = useState(() => readBoard(map));
  const [others, setOthers] = useState([]);
  const [tool, setTool] = useState('move');
  const [sel, setSel] = useState(null);
  const [edit, setEdit] = useState(null); // { id, text }
  const [draft, setDraft] = useState(null); // a shape being drawn, not shared until it is finished
  const stage = useRef(null);
  const drag = useRef(null);
  const sent = useRef(0);

  useEffect(() => {
    const on = () => setShapes(readBoard(map));
    on();
    map.observe(on);
    return () => map.unobserve(on);
  }, [map]);
  useEffect(() => () => undo.destroy(), [undo]);
  useEffect(() => {
    const on = () => {
      const list = [];
      for (const [id, st] of client.awareness.getStates()) if (id !== client.doc.clientID && st?.board && st.user) list.push({ id, name: st.user.name, color: st.user.color, x: st.board.x, y: st.board.y });
      setOthers((old) => (JSON.stringify(old) === JSON.stringify(list) ? old : list));
    };
    on();
    client.awareness.on('change', on);
    return () => {
      client.awareness.off('change', on);
      client.setLocal({ board: null });
    };
  }, [client]);

  const write = useCallback((fn) => client.doc.transact(fn, 'board'), [client]);
  const put = useCallback((id, s) => write(() => map.set(id, s)), [write, map]);
  const patch = (id, p) => map.get(id) && put(id, { ...map.get(id), ...p });
  const remove = useCallback(
    (id) =>
      write(() => {
        map.delete(id);
        for (const [k, s] of map.entries()) if (s?.from === id || s?.to === id) map.delete(k);
      }),
    [write, map],
  );

  const point = (e) => {
    const r = stage.current.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * BOARD_W, ((e.clientY - r.top) / r.height) * BOARD_H];
  };

  const down = (e) => {
    if (readOnly || e.button) return;
    const [px, py] = point(e);
    const at = client.now();
    if (edit) finishEdit();
    if (tool === 'move') {
      const id = e.target.closest?.('[data-id]')?.dataset.id ?? null;
      setSel(id);
      const s = id && map.get(id);
      if (!s) return;
      stage.current.setPointerCapture(e.pointerId);
      drag.current = { kind: 'move', id, px, py, was: s, moved: false };
      return;
    }
    e.preventDefault();
    stage.current.setPointerCapture(e.pointerId);
    if (tool === 'arrow') {
      const hit = shapeAt(shapes, px, py);
      drag.current = { kind: 'arrow', id: newId() };
      setDraft({ id: drag.current.id, type: 'arrow', seat, at, x1: px, y1: py, x2: px, y2: py, from: hit?.id ?? null, to: null });
    } else if (tool === 'pen') {
      drag.current = { kind: 'pen', id: newId() };
      setDraft({ id: drag.current.id, type: 'pen', seat, at, points: [[px, py]] });
    } else {
      const [w, h] = SIZE[tool];
      const id = newId();
      put(id, { type: tool, seat, at, x: Math.round(px - w / 2), y: Math.round(py - h / 2), w, h, text: '' });
      setSel(id);
      setEdit({ id, text: '' });
      setTool('move');
    }
  };

  const moved = (e) => {
    const [px, py] = point(e);
    const now = performance.now();
    const due = now - sent.current > 60;
    if (due && !readOnly) {
      sent.current = now;
      client.setLocal({ board: { x: Math.round(px), y: Math.round(py) } });
    }
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'arrow') setDraft((s) => s && { ...s, x2: px, y2: py, to: shapeAt(shapes, px, py)?.id ?? null });
    else if (d.kind === 'pen') setDraft((s) => s && (Math.hypot(px - s.points.at(-1)[0], py - s.points.at(-1)[1]) < 4 ? s : { ...s, points: [...s.points, [Math.round(px), Math.round(py)]] }));
    else if (due || d.last) moveBy(d, px - d.px, py - d.py);
  };

  const moveBy = (d, dx, dy) => {
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    const s = d.was;
    if (s.type === 'arrow') {
      if (!s.from && !s.to) patch(d.id, { x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy });
    } else if (s.type === 'pen') patch(d.id, { points: s.points.map(([a, b]) => [Math.round(a + dx), Math.round(b + dy)]) });
    else patch(d.id, { x: Math.round(s.x + dx), y: Math.round(s.y + dy) });
  };

  const up = (e) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const [px, py] = point(e);
    if (d.kind === 'move') return moveBy(d, px - d.px, py - d.py);
    const s = draft;
    setDraft(null);
    if (!s) return;
    const { id, ...rest } = s;
    if (s.type === 'arrow') {
      if (s.from && s.from === s.to) return;
      if (Math.hypot(s.x2 - s.x1, s.y2 - s.y1) < 20) return;
    } else if (s.points.length < 2) return;
    put(id, rest);
    if (s.type === 'arrow') setSel(id);
  };

  const finishEdit = () => {
    if (!edit) return;
    const s = map.get(edit.id);
    if (s && s.type === 'text' && !edit.text.trim()) remove(edit.id);
    else if (s && s.text !== edit.text) patch(edit.id, { text: edit.text.trim().slice(0, 120) });
    setEdit(null);
  };

  const onKey = (e) => {
    if (edit || readOnly) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? undo.redo() : undo.undo();
      return;
    }
    if (mod) return;
    const s = sel && map.get(sel);
    const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if ((e.key === 'Delete' || e.key === 'Backspace') && s) {
      remove(sel);
      setSel(null);
    } else if (e.key === 'Escape') {
      setSel(null);
      setTool('move');
    } else if (e.key === 'Enter' && s?.w) setEdit({ id: sel, text: s.text ?? '' });
    else if (step && s?.w) patch(sel, { x: s.x + step[0], y: s.y + step[1] });
    else {
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (!t) return;
      setTool(t.id);
    }
    e.preventDefault();
  };

  const editing = edit && shapes.find((s) => s.id === edit.id);
  const all = draft ? [...shapes, { ...draft }] : shapes;

  return (
    <div className="board" onKeyDown={onKey}>
      {!readOnly && (
        <div className="board__tools" role="toolbar" aria-label="Whiteboard tools">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className={tool === t.id ? 'is-on' : ''} aria-pressed={tool === t.id} onClick={() => setTool(t.id)} title={`${t.label} (${t.key.toUpperCase()})`}>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path d={t.d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{t.label}</span>
            </button>
          ))}
          <span className="board__gap" />
          <button type="button" onClick={() => undo.undo()}>
            Undo
          </button>
          <button type="button" disabled={!sel} onClick={() => (remove(sel), setSel(null))}>
            Delete
          </button>
        </div>
      )}
      <div className="board__fit">
        <div className={`board__stage board__stage--${tool}`} ref={stage} tabIndex={0} onPointerDown={down} onPointerMove={moved} onPointerUp={up} onPointerCancel={() => ((drag.current = null), setDraft(null))} onPointerLeave={() => client.setLocal({ board: null })} onDoubleClick={(e) => {
          const id = e.target.closest?.('[data-id]')?.dataset.id;
          const s = id && map.get(id);
          if (s?.w && !readOnly) setEdit({ id, text: s.text ?? '' });
        }}>
          <BoardSvg shapes={all} selected={sel} editing={edit?.id}>
            {others.map((o) => (
              <g key={o.id} className="bs-cursor" style={{ transform: `translate(${Number(o.x) || 0}px, ${Number(o.y) || 0}px)` }}>
                <path d="M0 0l6 17 3.6-7L17 7Z" fill={o.color} />
                <text x="18" y="24" fill={o.color}>
                  {o.name}
                </text>
              </g>
            ))}
          </BoardSvg>
          {editing && (
            <input
              className="board__input"
              autoFocus
              aria-label="Label"
              maxLength={120}
              value={edit.text}
              style={{ left: `${(editing.x / BOARD_W) * 100}%`, top: `${(editing.y / BOARD_H) * 100}%`, width: `${(editing.w / BOARD_W) * 100}%`, height: `${(editing.h / BOARD_H) * 100}%` }}
              onChange={(e) => setEdit({ ...edit, text: e.target.value })}
              onPointerDown={(e) => e.stopPropagation()}
              onBlur={finishEdit}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter' || e.key === 'Escape') {
                  finishEdit();
                  stage.current?.focus();
                }
              }}
            />
          )}
          {!all.length && !readOnly && (
            <div className="board__empty">
              <p>Sketch the idea before the code. You both draw here at the same time.</p>
              <button type="button" className="btn" onPointerDown={(e) => e.stopPropagation()} onClick={() => write(() => starterDiagram(newId(), seat, client.now()).forEach(([id, s]) => map.set(id, s)))}>
                Start from a web service diagram
              </button>
            </div>
          )}
          {!all.length && readOnly && <p className="board__empty">Nothing was drawn.</p>}
        </div>
      </div>
    </div>
  );
}
