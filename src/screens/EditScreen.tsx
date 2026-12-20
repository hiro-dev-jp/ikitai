import { useEffect, useRef, useState } from 'react';
import type { Nav } from '../nav';
import { usePlace } from '../hooks';
import { cleanDraft, savePlace, type CachedPlace } from '../db';
import { ApiError } from '../api';
import { PlaceForm, type Visit } from '../components/PlaceForm';
import { forgetDraft, takeDraft, useDraftSaver } from '../drafts';
import { isPlaceDraft, type PlaceDraft } from '../types';

type Conflict = { mine: PlaceDraft; mineVisit?: Visit; reloaded: boolean };
type Current = { draft: PlaceDraft; visit?: Visit };
/** ログインし直すときに保存する下書き。編集を始めたときの内容（version）もそのまま残す */
type SavedEdit = { base: CachedPlace; current: Current; conflict: Conflict | null };

const isVisited = (p: CachedPlace) => p.status === '行った' || p.status === 'また行きたい';
const isVisit = (v: unknown): v is Visit =>
  typeof v === 'object' && v !== null && typeof (v as Visit).visitedAt === 'string' && typeof (v as Visit).visitMemo === 'string';

const draftOf = (p: CachedPlace): PlaceDraft => ({ name: p.name, url: p.url, area: p.area, category: p.category, tags: p.tags, desire: p.desire, memo: p.memo });
const visitOf = (p: CachedPlace): Visit | undefined => (isVisited(p) ? { visitedAt: p.visitedAt?.slice(0, 10) ?? '', visitMemo: p.visitMemo } : undefined);

function isSavedEdit(id: string) {
  return (v: unknown): v is SavedEdit => {
    if (typeof v !== 'object' || v === null) return false;
    const s = v as SavedEdit;
    const okVisit = (x: unknown) => x === undefined || isVisit(x);
    return (
      typeof s.base === 'object' &&
      s.base !== null &&
      s.base.id === id &&
      typeof s.base.version === 'number' &&
      isPlaceDraft(s.current?.draft) &&
      okVisit(s.current.visit) &&
      (s.conflict === null || (isPlaceDraft(s.conflict?.mine) && okVisit(s.conflict.mineVisit) && typeof s.conflict.reloaded === 'boolean'))
    );
  };
}

export function EditScreen({ id, nav }: { id: string; nav: Nav }) {
  const live = usePlace(id);
  const draftKey = `edit:${id}`;
  // ログインし直す前に編集していた内容があれば、そのまま戻す（version も編集を始めたときのまま）
  const [restored] = useState(() => takeDraft(draftKey, isSavedEdit(id)));
  // 編集を始めたときの内容。この version で保存し、途中で他の人が更新していれば 409 で気づける
  const [base, setBase] = useState<CachedPlace | null>(restored?.base ?? null);
  const [formKey, setFormKey] = useState(0);
  const [conflict, setConflict] = useState<Conflict | null>(restored?.conflict ?? null);
  // フォームのいまの入力（控え・下書き保存に使う）
  const current = useRef<Current | null>(restored?.current ?? null);
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => forgetDraft(draftKey), [draftKey]);

  useDraftSaver(() => (base && current.current ? { key: draftKey, value: { base, current: current.current, conflict } satisfies SavedEdit } : null));

  useEffect(() => {
    if (live && !base) setBase(live);
  }, [live, base]);

  // 保存ボタンは画面の下にあるので、競合のお知らせが見える位置まで戻して読み上げ対象にする
  useEffect(() => {
    if (conflict && !conflict.reloaded) {
      noticeRef.current?.scrollIntoView({ block: 'start' });
      noticeRef.current?.focus();
    }
  }, [conflict]);

  // 編集中に他の人が削除しても、入力中のフォームは消さない（保存しようとしたときに知らせる）
  if (!base) {
    if (live !== null) return null;
    return (
      <div className="empty">
        <p>この場所は見つかりませんでした（他の人が削除したかもしれません）。</p>
        <button className="btn" onClick={nav.back}>
          戻る
        </button>
      </div>
    );
  }

  // 他の人の更新を読み込み直す。読み込み直す直前の入力を控えとして下に残す
  const reload = () => {
    if (!live) return;
    const mine = current.current ?? { draft: draftOf(base), visit: visitOf(base) };
    setConflict({ mine: mine.draft, mineVisit: mine.visit, reloaded: true });
    current.current = { draft: draftOf(live), visit: visitOf(live) };
    setBase(live);
    setFormKey((k) => k + 1);
  };

  // 復元した下書きは最初のフォームにだけ使う
  const fromRestore = formKey === 0 && restored;
  const initial = fromRestore ? restored.current.draft : draftOf(base);
  const initialVisit = fromRestore ? restored.current.visit : visitOf(base);

  return (
    <>
      <header className="page-head">
        <h1>編集</h1>
      </header>

      {conflict && !conflict.reloaded && (
        <div className="notice warn" role="alert" ref={noticeRef} tabIndex={-1}>
          <p>他の人が更新しました。再読み込みしてください。</p>
          <p className="sub">あなたの入力はまだ保存されていません。読み込み直すと、その時点の入力が下に控えとして残ります。</p>
          {live ? (
            <button className="btn primary" onClick={reload}>
              最新の内容を読み込む
            </button>
          ) : (
            <p>この場所は他の人が削除しました。</p>
          )}
        </div>
      )}

      <PlaceForm
        key={formKey}
        initial={initial}
        initialVisit={initialVisit}
        submitLabel="保存する"
        onCancel={() => {
          forgetDraft(draftKey);
          nav.back();
        }}
        onChange={(draft, visit) => (current.current = { draft, visit })}
        onSubmit={async (d, visit) => {
          try {
            await savePlace(base, { ...cleanDraft(d), ...(visit ? { visitedAt: visit.visitedAt || null, visitMemo: visit.visitMemo } : {}) });
            forgetDraft(draftKey);
            nav.back();
          } catch (err) {
            if (err instanceof ApiError && err.kind === 'conflict') {
              setConflict({ mine: d, mineVisit: visit, reloaded: false });
              return; // フォームの入力はそのまま残す
            }
            throw err; // ほかのエラーはフォームの下に出す
          }
        }}
      />

      {conflict?.reloaded && <MyDraft mine={conflict.mine} visit={conflict.mineVisit} onClose={() => setConflict(null)} />}
    </>
  );
}

/** 競合で保存できなかった、自分の入力内容。最新の内容に足し直すときの控え */
function MyDraft({ mine, visit, onClose }: { mine: PlaceDraft; visit?: Visit; onClose: () => void }) {
  const rows: [string, string][] = [
    ['場所名', mine.name],
    ['URL', mine.url],
    ['エリア', mine.area],
    ['カテゴリ', mine.category],
    ['タグ', mine.tags.join('・')],
    ['行きたい度', '★'.repeat(mine.desire)],
    ['メモ', mine.memo],
    ...(visit ? ([['行った日', visit.visitedAt], ['感想', visit.visitMemo]] as [string, string][]) : []),
  ];
  return (
    <section className="notice">
      <h2>保存できなかった、あなたの入力</h2>
      <p className="sub">上のフォームは最新の内容になっています。必要なところを見比べて入れ直し、「保存する」を押してください。</p>
      <dl className="detail">
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt>{k}</dt>
            <dd className="pre">{v || '—'}</dd>
          </div>
        ))}
      </dl>
      <button className="btn" onClick={onClose}>
        この控えを閉じる
      </button>
    </section>
  );
}
