import { useLiveQuery } from 'dexie-react-hooks';
import { db, type CachedPlace } from './db';
import { isLive } from './merge';

/** 全件（新しい順）。削除済みの印は除く。読み込み中は undefined */
export function usePlaces(): CachedPlace[] | undefined {
  return useLiveQuery(async () => (await db.places.orderBy('createdAt').reverse().toArray()).filter(isLive), []);
}

export function usePlace(id: string): CachedPlace | null | undefined {
  // 見つからない・削除済みのときは null、読み込み中は undefined
  return useLiveQuery(async () => {
    const p = await db.places.get(id);
    return p && isLive(p) ? p : null;
  }, [id]);
}

/** 登録済みエリアの一覧（重複なし、空は除く。削除済みの場所のエリアは出さない） */
export function useAreas(): string[] {
  return (
    useLiveQuery(async () => {
      const areas = (await db.places.toArray()).filter(isLive).map((p) => p.area);
      return [...new Set(areas)].filter((a) => a.trim() !== '').sort(); // 端末内版（IndexedDB のキー順）と同じ並び
    }, []) ?? []
  );
}
