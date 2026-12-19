import Dexie, { type Table } from 'dexie';
import type { Place, PlaceDraft, Status } from './types';

class IkitaiDB extends Dexie {
  places!: Table<Place, string>;

  constructor() {
    super('ikitai');
    this.version(1).stores({
      places: 'id, status, category, area, createdAt',
    });
  }
}

export const db = new IkitaiDB();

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

export function newPlace(draft: PlaceDraft, now = new Date()): Place {
  const iso = now.toISOString();
  return {
    ...cleanDraft(draft),
    id: crypto.randomUUID(),
    status: '行きたい',
    visitedAt: null,
    visitMemo: '',
    createdAt: iso,
    updatedAt: iso,
    lastSuggestedAt: null,
  };
}

export async function addPlace(draft: PlaceDraft): Promise<string> {
  const place = newPlace(draft);
  await db.places.add(place);
  return place.id;
}

export async function updatePlace(id: string, patch: Partial<Omit<Place, 'id' | 'createdAt'>>) {
  await db.places.update(id, { ...patch, updatedAt: new Date().toISOString() });
}

export async function changeStatus(id: string, status: Status, visit?: { visitedAt: string; visitMemo: string }) {
  if (status === '行った' && visit) {
    await updatePlace(id, { status, visitedAt: visit.visitedAt, visitMemo: visit.visitMemo });
  } else {
    await updatePlace(id, { status });
  }
}

/** 提案した場所の lastSuggestedAt を記録する（内容の編集ではないので updatedAt は変えない） */
export async function markSuggested(ids: string[], now = new Date()) {
  const iso = now.toISOString();
  await db.transaction('rw', db.places, async () => {
    for (const id of ids) await db.places.update(id, { lastSuggestedAt: iso });
  });
}

export async function deletePlace(id: string) {
  await db.places.delete(id);
}
