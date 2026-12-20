import { useEffect, useRef, useState } from 'react';
import type { BridgeItem } from '../extract/bridge';
import type { PlaceDraft } from '../types';
import { PlaceForm } from './PlaceForm';

/**
 * 読み取った場所を1件ずつ確認する途中の状態（AIブリッジとかんたん登録で共通）。
 * opIds は件ごとの二重保存防止の ID。ログインし直す下書きにも入れて、保存し直しても同じ ID になるようにする
 */
export type Review = { items: BridgeItem[]; index: number; saved: number; skipped: number; opIds?: string[] };

export function startReview(items: BridgeItem[]): Review {
  return { items, index: 0, saved: 0, skipped: 0, opIds: items.map(() => crypto.randomUUID()) };
}

/** 次の件へ進めた状態。最後まで終わったら next は null */
export function advance(r: Review, savedNow: boolean): { next: Review | null; saved: number; skipped: number } {
  const n = { ...r, index: r.index + 1, saved: r.saved + (savedNow ? 1 : 0), skipped: r.skipped + (savedNow ? 0 : 1) };
  return { next: n.index >= n.items.length ? null : n, saved: n.saved, skipped: n.skipped };
}

/** 下書きから戻した Review の opIds が正しいか（古い下書きで無ければ作り直す） */
export function withOpIds(r: Review): Review {
  const ok = Array.isArray(r.opIds) && r.opIds.length === r.items.length && r.opIds.every((x) => typeof x === 'string' && x.length > 0);
  return ok ? r : { ...r, opIds: r.items.map(() => crypto.randomUUID()) };
}

type Props = {
  review: Review;
  onChange: (d: PlaceDraft) => void;
  onSkip: () => void;
  onSave: (draft: PlaceDraft, opId: string) => Promise<void>;
  onAbort: () => void;
  abortLabel: string;
};

/** 1件分の確認フォーム。要確認の項目は枠で目立たせる */
export function ReviewStep({ review, onChange, onSkip, onSave, onAbort, abortLabel }: Props) {
  const item = review.items[review.index];
  const total = review.items.length;
  const hasUncertain = Object.values(item.uncertain).some(Boolean);
  // 保存中は「やめる」を押せないようにする（送った保存は止められないので、やめた後に重複して保存されないように）
  const [saving, setSaving] = useState(false);
  // 確認を始めたとき・次の件に進んだときに、読み上げとキーボードの位置を見出しへ移す
  const head = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    head.current?.focus();
  }, [review.index]);
  return (
    <section className="bridge-review">
      <p className="progress" ref={head} tabIndex={-1}>
        {total > 1 ? `${review.index + 1} / ${total} 件目を確認中` : '内容を確認して保存してください'}
      </p>
      {hasUncertain && <p className="note warn">枠で囲んだ「要確認」の項目は、AIの自信が低いか空欄です。確かめてください。</p>}
      {item.notes.length > 0 && (
        <ul className="note">
          {item.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <PlaceForm
        key={review.index}
        initial={item.draft}
        uncertain={item.uncertain}
        opId={review.opIds?.[review.index]}
        submitLabel={review.index + 1 < total ? '保存して次へ' : '保存する'}
        cancelLabel="スキップ"
        onChange={onChange}
        onCancel={onSkip}
        onSubmit={async (draft, _visit, opId) => {
          setSaving(true);
          try {
            await onSave(draft, opId);
          } finally {
            setSaving(false);
          }
        }}
      />
      <button className="link" onClick={onAbort} disabled={saving}>
        {abortLabel}
      </button>
    </section>
  );
}
