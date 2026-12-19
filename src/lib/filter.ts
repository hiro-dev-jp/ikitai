import type { Category, Place, Status, Tag } from '../types';

export type SortKey = 'new' | 'old' | 'desire';

export interface StockFilter {
  keyword: string;
  category: Category | '';
  area: string; // '' はすべて
  tags: Tag[]; // すべて含むもの（AND）
  status: Status | '';
  sort: SortKey;
}

export const defaultFilter = (): StockFilter => ({ keyword: '', category: '', area: '', tags: [], status: '', sort: 'new' });

/** 一覧の検索・絞り込み・並び替え（元の配列は変えない） */
export function filterPlaces(places: Place[], f: StockFilter): Place[] {
  // 空白区切りの語をすべて含むもの（場所名・エリア・メモのどれかに）
  const words = f.keyword.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const result = places.filter((p) => {
    if (f.category && p.category !== f.category) return false;
    if (f.area && p.area !== f.area) return false;
    if (f.status && p.status !== f.status) return false;
    if (!f.tags.every((t) => p.tags.includes(t))) return false;
    if (words.length) {
      const hay = `${p.name}\n${p.area}\n${p.memo}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });

  const byNew = (a: Place, b: Place) => b.createdAt.localeCompare(a.createdAt);
  if (f.sort === 'new') result.sort(byNew);
  else if (f.sort === 'old') result.sort((a, b) => -byNew(a, b));
  else result.sort((a, b) => b.desire - a.desire || byNew(a, b)); // 同じ行きたい度なら新しい順
  return result;
}

/** 既定から変えた絞り込みの数（並び替えとキーワードは数えない） */
export function activeFilterCount(f: StockFilter): number {
  return (f.category ? 1 : 0) + (f.area ? 1 : 0) + (f.status ? 1 : 0) + f.tags.length;
}
