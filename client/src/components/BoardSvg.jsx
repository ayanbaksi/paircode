// Draws whiteboard shapes. Shared by the live board and the report's replay.
import { arrowEnds, BOARD_H, BOARD_W } from '../../../shared/board.js';

const path = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${Math.round(x)} ${Math.round(y)}`).join('');

function Label({ s, hidden }) {
  if (hidden || !s.text) return null;
  // Break on spaces so a label stays inside its shape.
  const max = Math.max(6, Math.floor((s.w - 16) / 9.6));
  const lines = [''];
  for (const w of s.text.split(/\s+/)) {
    if (lines.at(-1) && `${lines.at(-1)} ${w}`.length > max) lines.push(w);
    else lines[lines.length - 1] = `${lines.at(-1)} ${w}`.trim();
  }
  const cy = s.y + s.h / 2 + (s.type === 'store' ? 7 : 0) - ((lines.length - 1) * 21) / 2;
  return (
    <text className="bs-label" textAnchor="middle">
      {lines.map((l, i) => (
        <tspan key={i} x={s.x + s.w / 2} y={cy + i * 21} dominantBaseline="central">
          {l}
        </tspan>
      ))}
    </text>
  );
}

function Shape({ s, byId, selected, editing }) {
  const cls = `bs bs-${s.type} bs--${s.seat} ${selected ? 'is-selected' : ''}`;
  if (s.type === 'arrow') {
    const e = arrowEnds(s, byId);
    return (
      <g className={cls} data-id={s.id}>
        <line className="bs-hit" {...e} />
        <line className="bs-line" {...e} markerEnd={`url(#bs-head-${s.seat})`} />
      </g>
    );
  }
  if (s.type === 'pen')
    return (
      <g className={cls} data-id={s.id}>
        <path className="bs-hit" d={path(s.points)} />
        <path className="bs-line" d={path(s.points)} />
      </g>
    );
  const r = 11;
  return (
    <g className={cls} data-id={s.id}>
      {s.type === 'store' ? (
        <>
          <path className="bs-body" d={`M${s.x} ${s.y + r}a${s.w / 2} ${r} 0 0 1 ${s.w} 0V${s.y + s.h - r}a${s.w / 2} ${r} 0 0 1 ${-s.w} 0Z`} />
          <path className="bs-rim" d={`M${s.x} ${s.y + r}a${s.w / 2} ${r} 0 0 0 ${s.w} 0`} />
        </>
      ) : (
        <rect className="bs-body" x={s.x} y={s.y} width={s.w} height={s.h} rx={s.type === 'text' ? 4 : 9} />
      )}
      <Label s={s} hidden={editing} />
    </g>
  );
}

export function BoardSvg({ shapes, selected, editing, children, label = 'Whiteboard', ...props }) {
  const byId = new Map(shapes.map((s) => [s.id, s]));
  return (
    <svg className="board-svg" viewBox={`0 0 ${BOARD_W} ${BOARD_H}`} role="img" aria-label={`${label}, ${shapes.length} ${shapes.length === 1 ? 'shape' : 'shapes'}`} {...props}>
      <defs>
        {['interviewer', 'candidate'].map((seat) => (
          <marker key={seat} id={`bs-head-${seat}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 10 5 0 10Z" className={`bs-head bs-head--${seat}`} />
          </marker>
        ))}
        <pattern id="bs-dots" width="25" height="25" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="1.1" className="bs-dot" />
        </pattern>
      </defs>
      <rect width={BOARD_W} height={BOARD_H} fill="url(#bs-dots)" />
      {shapes.map((s) => (
        <Shape key={s.id} s={s} byId={byId} selected={s.id === selected} editing={s.id === editing} />
      ))}
      {children}
    </svg>
  );
}
