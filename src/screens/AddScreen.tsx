import { useEffect, useRef, useState } from 'react';
import type { Nav } from '../nav';
import { emptyDraft, isPlaceDraft, type PlaceDraft } from '../types';
import { forgetDraft, takeDraft, useDraftSaver } from '../drafts';
import { addPlace } from '../db';
import { PlaceForm } from '../components/PlaceForm';
import { BRIDGE_DRAFT_KEY, BridgePanel, isSavedBridge } from '../components/BridgePanel';
import { UrlPanel } from '../components/UrlPanel';

type Mode = 'manual' | 'bridge' | 'url';
const MODES: { mode: Mode; label: string }[] = [
  { mode: 'manual', label: '手入力' },
  { mode: 'bridge', label: 'AIから' },
  { mode: 'url', label: 'URLから' },
];

export type Saved = { id: string; name: string };

export function AddScreen({ nav }: { nav: Nav }) {
  // ログインし直す前に AI ブリッジの途中だったら、その画面で開く
  const [mode, setMode] = useState<Mode>(() => (takeDraft(BRIDGE_DRAFT_KEY, isSavedBridge) ? 'bridge' : 'manual'));
  // 保存のたびにフォームを作り直して空に戻す
  const [formKey, setFormKey] = useState(0);
  const [saved, setSaved] = useState<Saved | null>(null);
  // ログインし直す前に手入力していた内容があれば戻す
  const [restored] = useState(() => takeDraft('add-manual', isPlaceDraft));
  const manual = useRef<PlaceDraft | null>(null);
  useEffect(() => forgetDraft('add-manual'), []);
  useDraftSaver(() => (manual.current && manual.current.name.trim() ? { key: 'add-manual', value: manual.current } : null));

  const onSaved = (s: Saved) => {
    setSaved(s);
    window.scrollTo(0, 0);
  };

  return (
    <>
      <header className="page-head">
        <h1>登録</h1>
      </header>

      <div className="segmented" role="tablist" aria-label="登録のしかた">
        {MODES.map((m) => (
          <button
            key={m.mode}
            role="tab"
            aria-selected={mode === m.mode}
            className={mode === m.mode ? 'on' : ''}
            onClick={() => {
              setMode(m.mode);
              setSaved(null);
            }}
          >
            {m.label}
          </button>
        ))}
      </div>

      {saved && (
        <div className="toast" role="status">
          「{saved.name}」を登録しました。
          <button className="link" onClick={() => nav.openDetail(saved.id)}>
            詳細を見る
          </button>
        </div>
      )}

      {/* 入口を切り替えても入力途中の内容が消えないよう、3つとも描画したまま隠す */}
      <div hidden={mode !== 'manual'}>
        <PlaceForm
          key={formKey}
          initial={formKey === 0 && restored ? restored : emptyDraft()}
          estimateFromText
          submitLabel="登録する"
          onChange={(d) => (manual.current = d)}
          onSubmit={async (draft, _visit, opId) => {
            const id = await addPlace(draft, opId);
            forgetDraft('add-manual');
            onSaved({ id, name: draft.name.trim() });
            setFormKey((k) => k + 1);
          }}
        />
      </div>
      <div hidden={mode !== 'bridge'}>
        <BridgePanel />
      </div>
      <div hidden={mode !== 'url'}>
        <UrlPanel onSaved={onSaved} />
      </div>
    </>
  );
}
