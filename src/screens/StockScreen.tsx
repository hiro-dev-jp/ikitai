import { useMemo, useState } from 'react';
import type { Nav } from '../nav';
import { useAreas, usePlaces } from '../hooks';
import { PlaceRow } from '../components/PlaceRow';
import { BackupPanel } from '../components/BackupPanel';
import { CATEGORIES, STATUSES, TAGS, type Category, type Status, type Tag } from '../types';
import { activeFilterCount, defaultFilter, filterPlaces, type SortKey, type StockFilter } from '../lib/filter';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'new', label: '新しい順' },
  { key: 'old', label: '古い順' },
  { key: 'desire', label: '行きたい度順' },
];

// 詳細を開いて戻っても条件が残るよう、画面の外に覚えておく（アプリを開いている間だけ）
let remembered = { filter: defaultFilter(), open: false };

export function StockScreen({ nav }: { nav: Nav }) {
  const places = usePlaces();
  const areas = useAreas();
  const [f, setFState] = useState<StockFilter>(() => remembered.filter);
  const [open, setOpenState] = useState(() => remembered.open);
  const setF = (next: StockFilter | ((prev: StockFilter) => StockFilter)) =>
    setFState((prev) => {
      const v = typeof next === 'function' ? next(prev) : next;
      remembered = { ...remembered, filter: v };
      return v;
    });
  const setOpen = (v: boolean) => {
    remembered = { ...remembered, open: v };
    setOpenState(v);
  };
  const shown = useMemo(() => (places ? filterPlaces(places, f) : []), [places, f]);

  if (!places) return null;

  const set = <K extends keyof StockFilter>(k: K, v: StockFilter[K]) => setF((prev) => ({ ...prev, [k]: v }));
  const toggleTag = (t: Tag) => set('tags', f.tags.includes(t) ? f.tags.filter((x) => x !== t) : [...f.tags, t]);
  const count = activeFilterCount(f);

  return (
    <>
      <header className="page-head">
        <h1>ストック</h1>
        <p className="sub">
          {shown.length === places.length ? `${places.length}件` : `${places.length}件中 ${shown.length}件`}・{SORTS.find((s) => s.key === f.sort)?.label}
        </p>
      </header>

      {places.length === 0 ? (
        <div className="empty">
          <p>ストックは空です。</p>
          <button className="btn primary" onClick={() => nav.goTab('add')}>
            登録する
          </button>
        </div>
      ) : (
        <>
          <div className="search-bar">
            <input type="search" value={f.keyword} onChange={(e) => set('keyword', e.target.value)} placeholder="🔍 場所名・エリア・メモで検索" aria-label="キーワード検索" />
            <button className={'btn' + (count ? ' active-filter' : '')} onClick={() => setOpen(!open)} aria-expanded={open}>
              絞り込み{count > 0 && ` (${count})`}
            </button>
          </div>

          {open && (
            <div className="filter-panel">
              <div className="filter-grid">
                <label>
                  <span className="label">カテゴリ</span>
                  <select value={f.category} onChange={(e) => set('category', e.target.value as Category | '')}>
                    <option value="">すべて</option>
                    {CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="label">エリア</span>
                  <select value={f.area} onChange={(e) => set('area', e.target.value)}>
                    <option value="">すべて</option>
                    {areas.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                    {/* 選んでいたエリアの場所がなくなっても、何で絞っているか分かるよう残す */}
                    {f.area && !areas.includes(f.area) && <option value={f.area}>{f.area}（該当なし）</option>}
                  </select>
                </label>
                <label>
                  <span className="label">状態</span>
                  <select value={f.status} onChange={(e) => set('status', e.target.value as Status | '')}>
                    <option value="">すべて</option>
                    {STATUSES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="label">並び替え</span>
                  <select value={f.sort} onChange={(e) => set('sort', e.target.value as SortKey)}>
                    {SORTS.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <span className="label">タグ（すべて含む）</span>
                <div className="chips">
                  {TAGS.map((t) => (
                    <button key={t} className={'chip' + (f.tags.includes(t) ? ' on' : '')} onClick={() => toggleTag(t)} aria-pressed={f.tags.includes(t)}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              {count > 0 && (
                <button className="link" onClick={() => setF({ ...defaultFilter(), keyword: f.keyword, sort: f.sort })}>
                  絞り込みを解除
                </button>
              )}
            </div>
          )}

          {shown.length === 0 ? (
            <div className="empty">
              <p>条件に合う場所がありません。</p>
              <p>キーワードや絞り込みを減らしてみてください。</p>
            </div>
          ) : (
            <ul className="list">
              {shown.map((p) => (
                <PlaceRow key={p.id} place={p} onOpen={nav.openDetail} />
              ))}
            </ul>
          )}
        </>
      )}

      {/* 設定は隅に小さく。登録0件でも新しい端末で復元できるよう常に出す */}
      <BackupPanel />
    </>
  );
}
