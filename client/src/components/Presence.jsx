const STATUS = { online: 'Online', away: 'Away', typing: 'Typing' };

export function Presence({ people }) {
  if (!people.length) return null;
  return (
    <ul className="presence" aria-label="People in the room">
      {people.map((p) => (
        <li key={p.id} className={`presence__person presence__person--${p.status}`} title={`${p.name}${p.self ? ' (you)' : ''}: ${p.role}, ${STATUS[p.status] ?? p.status}`}>
          <span className="presence__avatar" style={{ '--seat': p.color }}>
            {p.name.slice(0, 1).toUpperCase()}
            <span className="presence__dot" />
          </span>
          <span className="presence__text">
            <span className="presence__name">
              {p.name}
              {p.self && <span className="presence__you"> (you)</span>}
            </span>
            <span className="presence__status">{p.status === 'typing' ? 'typing…' : STATUS[p.status]}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
