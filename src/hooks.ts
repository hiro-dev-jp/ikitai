import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import type { Place } from './types';

/** 全件（新しい順）。読み込み中は undefined */
export function usePlaces(): Place[] | undefined {
  return useLiveQuery(() => db.places.orderBy('createdAt').reverse().toArray(), []);
}

export function usePlace(id: string): Place | null | undefined {
  // 見つからないときは null、読み込み中は undefined
  return useLiveQuery(async () => (await db.places.get(id)) ?? null, [id]);
}

/** 登録済みエリアの一覧（重複なし、空は除く） */
export function useAreas(): string[] {
  return (
    useLiveQuery(async () => {
      const keys = (await db.places.orderBy('area').uniqueKeys()) as string[];
      return keys.filter((k) => k.trim() !== '');
    }, []) ?? []
  );
}
