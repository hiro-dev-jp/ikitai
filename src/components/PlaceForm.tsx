import { useState, type FormEvent } from 'react';
import { CATEGORIES, TAGS, type Category, type Desire, type PlaceDraft, type Tag } from '../types';
import { useAreas } from '../hooks';

type Props = {
  initial: PlaceDraft;
  submitLabel: string;
  onSubmit: (draft: PlaceDraft) => void | Promise<void>;
  onCancel?: () => void;
  cancelLabel?: string;
  /** 要確認として目立たせる項目（AIブリッジの confidence: 低） */
  uncertain?: Partial<Record<keyof PlaceDraft, boolean>>;
  /** 推定された候補（キーワード辞書）。押すと反映する */
  hint?: { category?: Category; tags?: Tag[] };
};

export function PlaceForm({ initial, submitLabel, onSubmit, onCancel, cancelLabel = 'キャンセル', uncertain = {}, hint }: Props) {
  const [d, setD] = useState<PlaceDraft>(initial);
  const [error, setError] = useState('');
  const areas = useAreas();

  const set = <K extends keyof PlaceDraft>(k: K, v: PlaceDraft[K]) => setD((prev) => ({ ...prev, [k]: v }));
  const toggleTag = (t: Tag) => set('tags', d.tags.includes(t) ? d.tags.filter((x) => x !== t) : [...d.tags, t]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!d.name.trim()) {
      setError('場所名を入れてください');
      return;
    }
    setError('');
    await onSubmit(d);
  };

  const field = (k: keyof PlaceDraft) => 'field' + (uncertain[k] ? ' uncertain' : '');
  const checkMark = (k: keyof PlaceDraft) => (uncertain[k] ? <span className="check-badge">要確認</span> : null);

  const hintTags = hint?.tags?.filter((t) => !d.tags.includes(t)) ?? [];
  const hintCategory = hint?.category && hint.category !== d.category ? hint.category : undefined;

  return (
    <form className="place-form" onSubmit={submit} noValidate>
      <label className={field('name')}>
        <span className="label">場所名 <em>必須</em> {checkMark('name')}</span>
        <input value={d.name} onChange={(e) => set('name', e.target.value)} placeholder="例: ひだまり食堂" autoComplete="off" />
        {error && <span className="error">{error}</span>}
      </label>

      <label className={field('area')}>
        <span className="label">エリア {checkMark('area')}</span>
        <input value={d.area} onChange={(e) => set('area', e.target.value)} list="area-list" placeholder="例: 駅前、隣町" autoComplete="off" />
        <datalist id="area-list">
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
        <input type="url" inputMode="url" value={d.url} onChange={(e) => set('url', e.target.value)} placeholder="https://..." autoComplete="off" />
      </label>

      <label className={field('memo')}>
        <span className="label">メモ {checkMark('memo')}</span>
        <textarea value={d.memo} onChange={(e) => set('memo', e.target.value)} rows={3} />
      </label>

      <div className="form-actions">
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            {cancelLabel}
          </button>
        )}
        <button type="submit" className="btn primary">
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
