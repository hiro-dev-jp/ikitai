import { useEffect, useRef, useState } from 'react';
import type { Nav } from '../nav';
import { emptyDraft, isPlaceDraft, type PlaceDraft } from '../types';
import { forgetDraft, takeDraft, useDraftSaver } from '../drafts';
import { addPlace } from '../db';
import { PlaceForm } from '../components/PlaceForm';
import { BRIDGE_DRAFT_KEY, BridgePanel, isSavedBridge } from '../components/BridgePanel';
import { UrlPanel } from '../components/UrlPanel';
import { EASY_DRAFT_KEY, EasyPanel } from '../components/EasyPanel';

type Mode = 'easy' | 'manual' | 'url' | 'bridge';
// かんたん登録が主な入口。AIブリッジ（AIチャットを使う方法）は家族が迷わないよう「上級」として最後に置く
const MODES: { mode: Mode; label: string }[] = [
  { mode: 'easy', label: 'かんたん登録' },
  { mode: 'manual', label: '手入力' },
  { mode: 'url', label: 'URLから' },
  { mode: 'bridge', label: 'AIから（上級）' },
];
/** 手入力のメモ欄に入れられる長さ（サーバーの上限と同じ） */
const MEMO_MAX = 5000;
const MODE_DRAFT_KEY = 'add-mode';
const isMode = (v: unknown): v is Mode => MODES.some((m) => m.mode === v);
/** 手入力のフォームが空のまま（何も選んだり書いたりしていない）か */
function isUntouched(d: PlaceDraft | null): boolean {
  if (!d) return true;
  const e = emptyDraft();
  return !d.name.trim() && !d.url.trim() && !d.area.trim() && !d.memo.trim() && d.category === e.category && d.tags.length === 0 && d.desire === e.desire;
}

export type Saved = { id: string; name: string };

export function AddScreen({ nav }: { nav: Nav }) {
  // ログインし直す前に見ていた入口で開く。その記録がなければ下書きがある入口、なければかんたん登録
  const [mode, setMode] = useState<Mode>(
    () =>
      takeDraft(MODE_DRAFT_KEY, isMode) ??
      (takeDraft(BRIDGE_DRAFT_KEY, isSavedBridge) ? 'bridge' : takeDraft(EASY_DRAFT_KEY, isSavedBridge) ? 'easy' : takeDraft('add-manual', isPlaceDraft) ? 'manual' : 'easy'),
  );
  useEffect(() => forgetDraft(MODE_DRAFT_KEY), []);
  useDraftSaver(() => ({ key: MODE_DRAFT_KEY, value: mode }));
  // 保存のたびにフォームを作り直して空に戻す
  const [formKey, setFormKey] = useState(0);
  const [saved, setSaved] = useState<Saved | null>(null);
  // ログインし直す前に手入力していた内容があれば戻す
  const [restored] = useState(() => takeDraft('add-manual', isPlaceDraft));
  const [manualInitial, setManualInitial] = useState<PlaceDraft>(() => restored ?? emptyDraft());
  const manual = useRef<PlaceDraft | null>(null);
  useEffect(() => forgetDraft('add-manual'), []);
  useDraftSaver(() => (isUntouched(manual.current) ? null : { key: 'add-manual', value: manual.current }));

  // かんたん登録で読み取れなかったとき: 貼った文をメモ欄に入れて手入力へ（手入力に書きかけがあればそのまま）
  const toManual = (text: string) => {
    if (isUntouched(manual.current) && text.trim()) {
      setManualInitial({ ...emptyDraft(), memo: text.trim().slice(0, MEMO_MAX) });
      setFormKey((k) => k + 1);
    }
    setSaved(null);
    setMode('manual');
    window.scrollTo(0, 0);
  };

  const onSaved = (s: Saved) => {
    setSaved(s);
    window.scrollTo(0, 0);
  };

  return (
    <>
      <header className="page-head">
        <h1>登録</h1>
      </header>

      <div className="segmented four" role="tablist" aria-label="登録のしかた">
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

      {/* 入口を切り替えても入力途中の内容が消えないよう、すべて描画したまま隠す */}
      <div hidden={mode !== 'easy'}>
        <EasyPanel onManual={toManual} active={mode === 'easy'} />
      </div>
      <div hidden={mode !== 'manual'}>
        <PlaceForm
          key={formKey}
          initial={manualInitial}
          estimateFromText
          submitLabel="登録する"
          onChange={(d) => (manual.current = d)}
          onSubmit={async (draft, _visit, opId) => {
            const id = await addPlace(draft, opId);
            forgetDraft('add-manual');
            onSaved({ id, name: draft.name.trim() });
            setManualInitial(emptyDraft());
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
