import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { CATEGORIES, TAGS, type Category, type Desire, type PlaceDraft, type Tag } from '../types';
import { useAreas } from '../hooks';
import { normalizeUrl } from '../db';
import { ApiError } from '../api';
import { estimate } from '../extract/keywords';

export type Visit = { visitedAt: string; visitMemo: string };

type Props = {
  initial: PlaceDraft;
  /** 訪問済みの場所を編集するときだけ渡す。行った日・感想の欄が出る */
  initialVisit?: Visit;
  submitLabel: string;
  /** opId はこのフォームで1つに決まった ID。保存し直しても同じ値（登録の二重保存を防ぐのに使う） */
  onSubmit: (draft: PlaceDraft, visit: Visit | undefined, opId: string) => void | Promise<void>;
  /** 入力が変わるたびに呼ばれる（競合の控え・ログインし直すときの下書き保存に使う） */
  onChange?: (draft: PlaceDraft, visit?: Visit) => void;
  onCancel?: () => void;
  cancelLabel?: string;
  /** 要確認として目立たせる項目（AIブリッジの confidence: 低） */
  uncertain?: Partial<Record<keyof PlaceDraft, boolean>>;
  /** 推定された候補（キーワード辞書）。押すと反映する */
  hint?: { category?: Category; tags?: Tag[] };
  /** 場所名・メモに書かれた文からもキーワード辞書で候補を出す（登録時のみ） */
  estimateFromText?: boolean;
  /** 二重保存を防ぐ ID を外から決めるとき（ログインし直しても同じ ID で保存し直せるように） */
  opId?: string;
};

export function PlaceForm({ initial, initialVisit, submitLabel, onSubmit, onChange, onCancel, cancelLabel = 'キャンセル', uncertain = {}, hint, estimateFromText = false, opId: givenOpId }: Props) {
  const [d, setD] = useState<PlaceDraft>(initial);
  const [visit, setVisit] = useState<Visit | undefined>(initialVisit);
  const [nameError, setNameError] = useState('');
  const [urlError, setUrlError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  const [opId] = useState(() => givenOpId ?? crypto.randomUUID());
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    onChangeRef.current?.(d, visit);
  }, [d, visit]);
  const nameRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const areas = useAreas();
  // 同じ画面に複数のフォームがあっても id が重ならないようにする
  const uid = useId();
  const ids = { nameErr: `${uid}-name-err`, urlErr: `${uid}-url-err`, areas: `${uid}-areas` };

  const set = <K extends keyof PlaceDraft>(k: K, v: PlaceDraft[K]) => setD((prev) => ({ ...prev, [k]: v }));
  const toggleTag = (t: Tag) => set('tags', d.tags.includes(t) ? d.tags.filter((x) => x !== t) : [...d.tags, t]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return; // 連打による重複保存を防ぐ
    const badName = !d.name.trim();
    const badUrl = d.url.trim() !== '' && normalizeUrl(d.url) === '';
    setNameError(badName ? '場所名を入れてください' : '');
    setUrlError(badUrl ? 'URLの形式が正しくありません（空欄でもかまいません）' : '');
    // エラーのある欄へ移動して気づけるようにする
    if (badName) return nameRef.current?.focus();
    if (badUrl) return urlRef.current?.focus();
    setSaveError('');
    setBusy(true);
    try {
      await onSubmit(d, visit, opId);
    } catch (err) {
      console.error(err);
      setSaveError(err instanceof ApiError ? err.message : '保存できませんでした。もう一度お試しください。');
    } finally {
      setBusy(false);
    }
  };

  const field = (k: keyof PlaceDraft) => 'field' + (uncertain[k] ? ' uncertain' : '');
  const checkMark = (k: keyof PlaceDraft) => (uncertain[k] ? <span className="check-badge">要確認</span> : null);

  // 渡された候補と、入力中の文からの推定を合わせる。反映は利用者がボタンを押したときだけ
  const live = estimateFromText ? estimate(`${d.name} ${d.memo}`) : { tags: [] as Tag[], category: undefined };
  const hintTags = [...new Set([...(hint?.tags ?? []), ...live.tags])].filter((t) => !d.tags.includes(t));
  const suggested = hint?.category ?? live.category;
  const hintCategory = suggested && suggested !== d.category ? suggested : undefined;

  return (
    <form className="place-form" onSubmit={submit} noValidate>
      <label className={field('name')}>
        <span className="label">場所名 <em>必須</em> {checkMark('name')}</span>
        <input
          ref={nameRef}
          value={d.name}
          onChange={(e) => set('name', e.target.value)}
          placeholder="例: ひだまり食堂"
          autoComplete="off"
          aria-invalid={!!nameError}
          aria-describedby={nameError ? ids.nameErr : undefined}
        />
        {nameError && (
          <span className="error" id={ids.nameErr}>
            {nameError}
          </span>
        )}
      </label>

      <label className={field('area')}>
        <span className="label">エリア {checkMark('area')}</span>
        <input value={d.area} onChange={(e) => set('area', e.target.value)} list={ids.areas} placeholder="例: 駅前、隣町" autoComplete="off" />
        <datalist id={ids.areas}>
          {areas.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
      </label>

      <div className={field('category')}>
        <span className="label">カテゴリ {checkMark('category')}</span>
        <div className="chips">
          {CATEGORIES.map((c) => (
            <button type="button" key={c} className={'chip' + (d.category === c ? ' on' : '')} onClick={() => set('category', c)} aria-pressed={d.category === c}>
              {c}
            </button>
          ))}
        </div>
        {hintCategory && (
          <button type="button" className="hint" onClick={() => set('category', hintCategory)}>
            推定: {hintCategory} にする
          </button>
        )}
      </div>

      <div className={field('tags')}>
        <span className="label">タグ {checkMark('tags')}</span>
        <div className="chips">
          {TAGS.map((t) => (
            <button type="button" key={t} className={'chip' + (d.tags.includes(t) ? ' on' : '')} onClick={() => toggleTag(t)} aria-pressed={d.tags.includes(t)}>
              {t}
            </button>
          ))}
        </div>
        {hintTags.length > 0 && (
          <button type="button" className="hint" onClick={() => set('tags', [...d.tags, ...hintTags])}>
            推定: {hintTags.join('・')} を追加
          </button>
        )}
      </div>

      <div className={field('desire')}>
        <span className="label">行きたい度 {checkMark('desire')}</span>
        <div className="chips">
          {([1, 2, 3] as Desire[]).map((n) => (
            <button type="button" key={n} className={'chip' + (d.desire === n ? ' on' : '')} onClick={() => set('desire', n)} aria-pressed={d.desire === n}>
              {'★'.repeat(n)}
            </button>
          ))}
        </div>
      </div>

      <label className={field('url')}>
        <span className="label">URL {checkMark('url')}</span>
        <input
          ref={urlRef}
          type="url"
          inputMode="url"
          value={d.url}
          onChange={(e) => set('url', e.target.value)}
          placeholder="https://..."
          autoComplete="off"
          aria-invalid={!!urlError}
          aria-describedby={urlError ? ids.urlErr : undefined}
        />
        {urlError && (
          <span className="error" id={ids.urlErr}>
            {urlError}
          </span>
        )}
      </label>

      <label className={field('memo')}>
        <span className="label">メモ {checkMark('memo')}</span>
        <textarea value={d.memo} onChange={(e) => set('memo', e.target.value)} rows={3} />
      </label>

      {visit && (
        <>
          <label className="field">
            <span className="label">行った日</span>
            <input type="date" value={visit.visitedAt} onChange={(e) => setVisit({ ...visit, visitedAt: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">感想メモ</span>
            <textarea rows={3} value={visit.visitMemo} onChange={(e) => setVisit({ ...visit, visitMemo: e.target.value })} />
          </label>
        </>
      )}

      {saveError && (
        <p className="error" role="alert">
          {saveError}
        </p>
      )}

      <div className="form-actions">
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
        )}
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? '保存中…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
