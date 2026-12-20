import { useState } from 'react';
import { emptyDraft, type PlaceDraft } from '../types';
import { addPlace, normalizeUrl } from '../db';
import { fetchPageMeta } from '../extract/urlMeta';
import { estimate, type Estimate } from '../extract/keywords';
import { PlaceForm } from './PlaceForm';
import type { Saved } from '../screens/AddScreen';

type Loaded = { draft: PlaceDraft; hint: Estimate; message: string };

export function UrlPanel({ onSaved }: { onSaved: (s: Saved) => void }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [formKey, setFormKey] = useState(0);

  const load = async () => {
    const u = normalizeUrl(url);
    if (!u) {
      setError('URLの形式が正しくありません。');
      return;
    }
    setError('');
    setBusy(true);
    const meta = await fetchPageMeta(u);
    setBusy(false);

    const draft = { ...emptyDraft(), url: u };
    if (meta) {
      draft.name = meta.title;
      draft.memo = meta.description;
    }
    setLoaded({
      draft,
      hint: estimate(`${meta?.title ?? ''} ${meta?.description ?? ''}`),
      // 取得できなくてもエラーにせず、そのまま手入力で続けてもらう
      message: meta
        ? 'ページのタイトルと説明文を入れました。場所名をお店の名前に直してから保存してください。'
        : 'このページの情報は取得できませんでした（多くのサイトは外部から読み取れません）。URLは入れてあるので、残りを手入力してください。',
    });
    setFormKey((k) => k + 1);
  };

  if (loaded) {
    return (
      <section>
        <p className="note">{loaded.message}</p>
        <PlaceForm
          key={formKey}
          initial={loaded.draft}
          hint={loaded.hint}
          estimateFromText
          submitLabel="登録する"
          cancelLabel="URLを入れ直す"
          onCancel={() => setLoaded(null)}
          onSubmit={async (draft, _visit, opId) => {
            const id = await addPlace(draft, opId);
            onSaved({ id, name: draft.name.trim() });
            setLoaded(null);
            setUrl('');
          }}
        />
      </section>
    );
  }

  return (
    <section className="bridge">
      <label className="field">
        <span className="label">URLを貼り付け</span>
        <input
          type="url"
          inputMode="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://..."
          autoComplete="off"
          aria-invalid={!!error}
          aria-describedby={error ? 'url-load-error' : undefined}
        />
      </label>
      {error && (
        <p className="error" id="url-load-error">
          {error}
        </p>
      )}
      <button className="btn primary big" onClick={load} disabled={!url.trim() || busy}>
        {busy ? '読み込み中…' : '読み込む'}
      </button>
      <p className="note">ページのタイトルと説明文を取得できれば自動で入れ、カテゴリ・タグの候補も表示します。</p>
    </section>
  );
}
