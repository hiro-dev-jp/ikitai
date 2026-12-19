import type { Nav } from '../nav';
import { usePlaces } from '../hooks';
import { PlaceRow } from '../components/PlaceRow';

export function HomeScreen({ nav }: { nav: Nav }) {
  const places = usePlaces();
  if (!places) return null;

  return (
    <>
      <header className="page-head">
        <h1>いきたい</h1>
        <p className="sub">今週末、どこ行く？</p>
      </header>

      {places.length === 0 ? (
        <div className="empty">
          <p>まだ登録がありません。</p>
          <p>気になったお店やおでかけ先を、まず1件登録してみましょう。</p>
          <button className="btn primary" onClick={() => nav.goTab('add')}>
            登録する
          </button>
        </div>
      ) : (
        <section>
          <h2>最近登録した場所</h2>
          <ul className="list">
            {places.slice(0, 5).map((p) => (
              <PlaceRow key={p.id} place={p} onOpen={nav.openDetail} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
