import type { Place, RemotePlace } from './types';

/** 端末のキャッシュに置く形 = サーバーの内容 ＋ 端末ごとの lastSuggestedAt（週末提案の記録） */
export type CachedPlace = RemotePlace & Pick<Place, 'lastSuggestedAt'>;

/**
 * サーバーから届いた1件を、キャッシュにどう反映するか。
 * - キャッシュのほうが新しい version なら何もしない（遅れて届いた古い応答で巻き戻さない）
 * - それ以外は置き換える。削除されたものも「削除済みの印」（deletedAt 付き）として残し、
 *   削除前の古い応答が遅れて届いても復活しないようにする。画面には出さない
 * - lastSuggestedAt だけは端末のものを残す
 */
export function mergeRemote(old: CachedPlace | undefined, incoming: RemotePlace): 'skip' | CachedPlace {
  if (old && old.version > incoming.version) return 'skip';
  return { ...incoming, lastSuggestedAt: old?.lastSuggestedAt ?? null };
}

/** 画面に出す（削除済みの印でない）ものか */
export const isLive = (p: CachedPlace) => !p.deletedAt;

/** バックアップ用に、端末内版と同じ形（Place）にそろえる。作成者などのメールアドレスはファイルに入れない */
export function toPlainPlace(p: CachedPlace): Place {
  return {
    id: p.id,
    name: p.name,
    url: p.url,
    area: p.area,
    category: p.category,
    tags: p.tags,
    desire: p.desire,
    memo: p.memo,
    status: p.status,
    visitedAt: p.visitedAt,
    visitMemo: p.visitMemo,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    lastSuggestedAt: p.lastSuggestedAt,
  };
}
