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

export function newPlace(draft: PlaceDraft, now = new Date()): Place {
  const iso = now.toISOString();
  return {
    ...draft,
    name: draft.name.trim(),
    url: draft.url.trim(),
    area: draft.area.trim(),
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

export async function deletePlace(id: string) {
  await db.places.delete(id);
}
