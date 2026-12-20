import Dexie, { type Table } from 'dexie';
import type { PlaceDraft, RemotePlace, Status } from './types';
import { api, ApiError, type EditableFields } from './api';
import { mergeRemote, type CachedPlace } from './merge';

export type { CachedPlace } from './merge';

/**
 * 端末の IndexedDB は、家族共有データ（正本は D1）のキャッシュ。オフラインでも一覧・詳細を見るために使う。
 * 端末内版（DB 名 ikitai）とは別の名前にして、混ざらないようにする。
 */
class CacheDB extends Dexie {
  places!: Table<CachedPlace, string>;
  meta!: Table<{ key: string; value: string }, string>;

  constructor() {
    super('ikitai-shared');
    this.version(1).stores({
      places: 'id, status, category, area, createdAt',
      meta: 'key',
    });
  }
}

export const db = new CacheDB();

/** URL を正規化する。スキームがなければ https:// を補い、http(s) 以外は空にする */
export function normalizeUrl(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

/** 保存前の整形（前後の空白除去、URL正規化） */
export function cleanDraft(draft: PlaceDraft): PlaceDraft {
  return { ...draft, name: draft.name.trim(), area: draft.area.trim(), url: normalizeUrl(draft.url) };
}

/** サーバーから届いた内容をキャッシュに反映する */
export async function applyRemote(list: RemotePlace[]) {
  await db.transaction('rw', db.places, async () => {
    for (const p of list) {
      const r = mergeRemote(await db.places.get(p.id), p);
      if (r === 'delete') await db.places.delete(p.id);
      else if (r !== 'skip') await db.places.put(r);
    }
  });
}

const editableOf = (p: CachedPlace): EditableFields => ({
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
});

/** 登録（サーバーに保存できたら、キャッシュにも入れる） */
export async function addPlace(draft: PlaceDraft): Promise<string> {
  const place = await api.create({ id: crypto.randomUUID(), ...cleanDraft(draft), status: '行きたい', visitedAt: null, visitMemo: '' });
  await applyRemote([place]);
  return place.id;
}

/**
 * 更新。base は編集を始めたときの内容（その version で保存する）。
 * 他の人が先に更新していたら 409 になり、キャッシュをサーバーの最新に入れ替えてから ApiError（conflict）を投げる。
 */
export async function savePlace(base: CachedPlace, changes: Partial<EditableFields>): Promise<CachedPlace> {
  try {
    const place = await api.update(base.id, { ...editableOf(base), ...changes, version: base.version });
    await applyRemote([place]);
    return { ...place, lastSuggestedAt: base.lastSuggestedAt };
  } catch (err) {
    if (err instanceof ApiError && err.kind === 'conflict' && err.current) await applyRemote([err.current]);
    if (err instanceof ApiError && err.kind === 'not_found') await db.places.delete(base.id);
    throw err;
  }
}

export async function changeStatus(base: CachedPlace, status: Status, visit?: { visitedAt: string; visitMemo: string }) {
  await savePlace(base, status === '行った' && visit ? { status, visitedAt: visit.visitedAt, visitMemo: visit.visitMemo } : { status });
}

/** 削除（サーバーでは削除フラグ）。見ていた内容のあとに他の人が更新していたら 409 */
export async function deletePlace(base: CachedPlace) {
  try {
    await applyRemote([await api.remove(base.id, base.version)]);
  } catch (err) {
    if (err instanceof ApiError && err.kind === 'conflict' && err.current) await applyRemote([err.current]);
    // すでに誰かが消していたなら、消えた状態にそろえるだけでよい
    if (err instanceof ApiError && err.kind === 'not_found') {
      await db.places.delete(base.id);
      return;
    }
    throw err;
  }
}

/** 提案した場所の lastSuggestedAt を記録する。端末ごとの記録なのでサーバーには送らない */
export async function markSuggested(ids: string[], now = new Date()) {
  const iso = now.toISOString();
  await db.transaction('rw', db.places, async () => {
    for (const id of ids) await db.places.update(id, { lastSuggestedAt: iso });
  });
}
