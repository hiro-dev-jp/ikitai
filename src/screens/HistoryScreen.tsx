import type { Nav } from '../nav';
import { usePlaces } from '../hooks';
import { PlaceRow } from '../components/PlaceRow';
import { formatDate } from '../lib/format';

export function HistoryScreen({ nav }: { nav: Nav }) {
  const places = usePlaces();
  if (!places) return null;

  // 行った日の新しい順。日付がないものは最後
  const visited = places
    .filter((p) => p.status === '行った' || p.status === 'また行きたい')
    .sort((a, b) => (b.visitedAt ?? '').localeCompare(a.visitedAt ?? ''));

  return (
    <>
      <header className="page-head">
        <h1>履歴</h1>
        <p className="sub">行った場所 {visited.length}件</p>
      </header>
      {visited.length === 0 ? (
        <div className="empty">
          <p>まだ行った場所はありません。</p>
          <p>出かけたら、詳細画面で「行った」にすると、ここに残ります。</p>
        </div>
      ) : (
        <ul className="list">
          {visited.map((p) => (
            <PlaceRow
              key={p.id}
              place={p}
              onOpen={nav.openDetail}
              extra={
                (p.visitedAt || p.visitMemo) && (
                  <span className="visit">
                    {p.visitedAt && <b>{formatDate(p.visitedAt)}</b>} {p.visitMemo}
                  </span>
                )
              }
            />
          ))}
        </ul>
      )}
    </>
  );
}
