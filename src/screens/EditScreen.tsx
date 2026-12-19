import type { Nav } from '../nav';
import { usePlace } from '../hooks';
import { updatePlace } from '../db';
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

  return (
    <>
      <header className="page-head">
        <h1>編集</h1>
      </header>
      <PlaceForm
        initial={{ name: place.name, url: place.url, area: place.area, category: place.category, tags: place.tags, desire: place.desire, memo: place.memo }}
        submitLabel="保存する"
        onCancel={nav.back}
        onSubmit={async (d) => {
          await updatePlace(id, { ...d, name: d.name.trim(), url: d.url.trim(), area: d.area.trim() });
          nav.back();
        }}
      />
    </>
  );
}
