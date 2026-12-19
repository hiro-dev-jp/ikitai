import { useState } from 'react';
import type { Nav } from '../nav';
import { emptyDraft } from '../types';
import { addPlace } from '../db';
import { PlaceForm } from '../components/PlaceForm';
import { BridgePanel } from '../components/BridgePanel';
import { UrlPanel } from '../components/UrlPanel';

type Mode = 'manual' | 'bridge' | 'url';
const MODES: { mode: Mode; label: string }[] = [
  { mode: 'manual', label: '手入力' },
  { mode: 'bridge', label: 'AIから' },
  { mode: 'url', label: 'URLから' },
];

export type Saved = { id: string; name: string };

export function AddScreen({ nav }: { nav: Nav }) {
  const [mode, setMode] = useState<Mode>('manual');
  // 保存のたびにフォームを作り直して空に戻す
  const [formKey, setFormKey] = useState(0);
  const [saved, setSaved] = useState<Saved | null>(null);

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
          initial={emptyDraft()}
          estimateFromText
          submitLabel="登録する"
          onSubmit={async (draft) => {
            const id = await addPlace(draft);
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
