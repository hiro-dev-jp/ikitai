import { useEffect, useRef, useState } from 'react';
import type { Nav } from '../nav';
import { usePlace } from '../hooks';
import { cleanDraft, savePlace, type CachedPlace } from '../db';
import { ApiError } from '../api';
import { PlaceForm, type Visit } from '../components/PlaceForm';
import type { PlaceDraft } from '../types';

type Conflict = { mine: PlaceDraft; mineVisit?: Visit; reloaded: boolean };

const isVisited = (p: CachedPlace) => p.status === '行った' || p.status === 'また行きたい';

export function EditScreen({ id, nav }: { id: string; nav: Nav }) {
  const live = usePlace(id);
  // 編集を始めたときの内容。この version で保存し、途中で他の人が更新していれば 409 で気づける
  const [base, setBase] = useState<CachedPlace | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [conflict, setConflict] = useState<Conflict | null>(null);

  const noticeRef = useRef<HTMLDivElement>(null);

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

  // 他の人の更新を読み込み直す。入力していた内容は下に残す
  const reload = () => {
    if (!live) return;
    setBase(live);
    setFormKey((k) => k + 1);
    setConflict((c) => (c ? { ...c, reloaded: true } : c));
  };

  // 行った場所は、状態を変えずに行った日・感想も直せるようにする
  const visited = isVisited(base);

  return (
    <>
      <header className="page-head">
        <h1>編集</h1>
      </header>

      {conflict && !conflict.reloaded && (
        <div className="notice warn" role="alert" ref={noticeRef} tabIndex={-1}>
          <p>他の人が更新しました。再読み込みしてください。</p>
          <p className="sub">あなたの入力はまだ保存されていません。読み込み直しても、入力していた内容は下に残ります。</p>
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
        initial={{ name: base.name, url: base.url, area: base.area, category: base.category, tags: base.tags, desire: base.desire, memo: base.memo }}
        initialVisit={visited ? { visitedAt: base.visitedAt?.slice(0, 10) ?? '', visitMemo: base.visitMemo } : undefined}
        submitLabel="保存する"
        onCancel={nav.back}
        onSubmit={async (d, visit) => {
          try {
            await savePlace(base, { ...cleanDraft(d), ...(visit ? { visitedAt: visit.visitedAt || null, visitMemo: visit.visitMemo } : {}) });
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
