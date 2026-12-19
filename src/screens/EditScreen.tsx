import type { Nav } from '../nav';
import { usePlace } from '../hooks';
import { cleanDraft, updatePlace } from '../db';
import { PlaceForm } from '../components/PlaceForm';

export function EditScreen({ id, nav }: { id: string; nav: Nav }) {
  const place = usePlace(id);
  if (place === undefined) return null;
  if (place === null) {
    return (
      <div className="empty">
        <p>この場所は見つかりませんでした。</p>
        <button className="btn" onClick={nav.back}>
          戻る
        </button>
      </div>
    );
  }

  // 行った場所は、状態を変えずに行った日・感想も直せるようにする
  const visited = place.status === '行った' || place.status === 'また行きたい';

  return (
    <>
      <header className="page-head">
        <h1>編集</h1>
      </header>
      <PlaceForm
        initial={{ name: place.name, url: place.url, area: place.area, category: place.category, tags: place.tags, desire: place.desire, memo: place.memo }}
        initialVisit={visited ? { visitedAt: place.visitedAt?.slice(0, 10) ?? '', visitMemo: place.visitMemo } : undefined}
        submitLabel="保存する"
        onCancel={nav.back}
        onSubmit={async (d, visit) => {
          await updatePlace(id, { ...cleanDraft(d), ...(visit ? { visitedAt: visit.visitedAt || null, visitMemo: visit.visitMemo } : {}) });
          nav.back();
        }}
      />
    </>
  );
}
