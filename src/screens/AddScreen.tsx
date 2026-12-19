import { useState } from 'react';
import type { Nav } from '../nav';
import { emptyDraft } from '../types';
import { addPlace } from '../db';
import { PlaceForm } from '../components/PlaceForm';

export function AddScreen({ nav }: { nav: Nav }) {
  // 保存のたびにフォームを作り直して空に戻す
  const [formKey, setFormKey] = useState(0);
  const [saved, setSaved] = useState<{ id: string; name: string } | null>(null);

  return (
    <>
      <header className="page-head">
        <h1>登録</h1>
      </header>

      {saved && (
        <div className="toast" role="status">
          「{saved.name}」を登録しました。
          <button className="link" onClick={() => nav.openDetail(saved.id)}>
            詳細を見る
          </button>
        </div>
      )}

      <PlaceForm
        key={formKey}
        initial={emptyDraft()}
        submitLabel="登録する"
        onSubmit={async (draft) => {
          const id = await addPlace(draft);
          setSaved({ id, name: draft.name.trim() });
          setFormKey((k) => k + 1);
          window.scrollTo(0, 0);
        }}
      />
    </>
  );
}
