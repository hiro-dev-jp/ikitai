import type { Place } from '../types';

export function StatusBadge({ status }: { status: Place['status'] }) {
  const cls = { 行きたい: 'want', 行った: 'went', また行きたい: 'again', 見送り: 'skip' }[status];
  return <span className={`badge status-${cls}`}>{status}</span>;
}

export function TagList({ place }: { place: Place }) {
  return (
    <span className="meta">
      <span className="cat">{place.category}</span>
      {place.area && <span>📍{place.area}</span>}
      {place.tags.map((t) => (
        <span key={t} className="tag">
          {t}
        </span>
      ))}
    </span>
  );
}

export function PlaceRow({ place, onOpen, extra }: { place: Place; onOpen: (id: string) => void; extra?: React.ReactNode }) {
  return (
    <li>
      <button className="row" onClick={() => onOpen(place.id)}>
        <span className="row-head">
          <span className="name">{place.name}</span>
          <StatusBadge status={place.status} />
        </span>
        <TagList place={place} />
        {extra}
      </button>
    </li>
  );
}
