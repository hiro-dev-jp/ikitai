import type { Nav } from '../nav';
import { usePlaces } from '../hooks';
import { PlaceRow } from '../components/PlaceRow';

export function StockScreen({ nav }: { nav: Nav }) {
  const places = usePlaces();
  if (!places) return null;

  return (
    <>
      <header className="page-head">
        <h1>ストック</h1>
        <p className="sub">{places.length}件</p>
      </header>
      {places.length === 0 ? (
        <div className="empty">
          <p>ストックは空です。「登録」から追加しましょう。</p>
        </div>
      ) : (
        <ul className="list">
          {places.map((p) => (
            <PlaceRow key={p.id} place={p} onOpen={nav.openDetail} />
          ))}
        </ul>
      )}
    </>
  );
}
