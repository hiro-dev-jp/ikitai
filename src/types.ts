export const CATEGORIES = ['グルメ', 'カフェ', '公園', '室内遊び', '観光', '買い物', 'その他'] as const;
export const TAGS = ['雨の日OK', '駐車場あり', '子連れOK', 'ベビーカー可', '予約必要', '屋外', '無料'] as const;
export const STATUSES = ['行きたい', '行った', 'また行きたい', '見送り'] as const;

export type Category = (typeof CATEGORIES)[number];
export type Tag = (typeof TAGS)[number];
export type Status = (typeof STATUSES)[number];
export type Desire = 1 | 2 | 3;

export interface Place {
  id: string;
  name: string;
  url: string;
  area: string;
  category: Category;
  tags: Tag[];
  desire: Desire;
  memo: string;
  status: Status;
  visitedAt: string | null;
  visitMemo: string;
  createdAt: string;
  updatedAt: string;
  lastSuggestedAt: string | null;
}

/** 家族共有版でサーバー（D1）が持つ形。lastSuggestedAt は端末ごとなのでサーバーには置かない */
export interface RemotePlace extends Omit<Place, 'lastSuggestedAt'> {
  createdBy: string;
  updatedBy: string;
  deletedAt: string | null;
  version: number;
}

/** 登録・編集フォームで人が入力する項目 */
export type PlaceDraft = Pick<Place, 'name' | 'url' | 'area' | 'category' | 'tags' | 'desire' | 'memo'>;

export const emptyDraft = (): PlaceDraft => ({
  name: '',
  url: '',
  area: '',
  category: 'その他',
  tags: [],
  desire: 2,
  memo: '',
});

export const isCategory = (v: unknown): v is Category => CATEGORIES.includes(v as Category);
export const isTag = (v: unknown): v is Tag => TAGS.includes(v as Tag);
export const isStatus = (v: unknown): v is Status => STATUSES.includes(v as Status);

/** sessionStorage などから戻した値が PlaceDraft の形か（下書きの復元用） */
export function isPlaceDraft(v: unknown): v is PlaceDraft {
  if (typeof v !== 'object' || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.name === 'string' &&
    typeof d.url === 'string' &&
    typeof d.area === 'string' &&
    isCategory(d.category) &&
    Array.isArray(d.tags) &&
    d.tags.every(isTag) &&
    (d.desire === 1 || d.desire === 2 || d.desire === 3) &&
    typeof d.memo === 'string'
  );
}
