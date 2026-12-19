import { isCategory, isStatus, isTag, type Desire, type Place } from '../types';

/** バックアップファイルの形式。将来の移行のため版数を持たせる */
export interface BackupFile {
  app: 'ikitai';
  version: 1;
  exportedAt: string;
  places: Place[];
}

export function toBackupJson(places: Place[], now = new Date()): string {
  const data: BackupFile = { app: 'ikitai', version: 1, exportedAt: now.toISOString(), places };
  return JSON.stringify(data, null, 2);
}

export function backupFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `ikitai-backup-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}.json`;
}

export type BackupResult = { ok: true; places: Place[]; skipped: number } | { ok: false; error: string };

const isStr = (v: unknown): v is string => typeof v === 'string';
const isIsoDate = (v: unknown): v is string => isStr(v) && !Number.isNaN(new Date(v).getTime());

/** 1件分を検証する。必須項目が壊れていれば null（その件は取り込まない） */
function toPlace(raw: unknown): Place | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!isStr(r.id) || !r.id || !isStr(r.name) || !r.name.trim()) return null;
  if (!isCategory(r.category) || !isStatus(r.status)) return null;
  if (!isIsoDate(r.createdAt)) return null;
  const desire = r.desire === 1 || r.desire === 2 || r.desire === 3 ? (r.desire as Desire) : 2;
  return {
    id: r.id,
    name: r.name,
    url: isStr(r.url) ? r.url : '',
    area: isStr(r.area) ? r.area : '',
    category: r.category,
    tags: Array.isArray(r.tags) ? [...new Set(r.tags.filter(isTag))] : [],
    desire,
    memo: isStr(r.memo) ? r.memo : '',
    status: r.status,
    visitedAt: isIsoDate(r.visitedAt) ? r.visitedAt : null,
    visitMemo: isStr(r.visitMemo) ? r.visitMemo : '',
    createdAt: r.createdAt,
    updatedAt: isIsoDate(r.updatedAt) ? r.updatedAt : r.createdAt,
    lastSuggestedAt: isIsoDate(r.lastSuggestedAt) ? r.lastSuggestedAt : null,
  };
}

/** バックアップファイルの中身を検証する。形式が違っても例外は投げない */
export function parseBackup(text: string): BackupResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'JSONファイルとして読めませんでした。' };
  }
  const d = data as Partial<BackupFile> | null;
  if (!d || typeof d !== 'object' || d.app !== 'ikitai' || !Array.isArray(d.places)) {
    return { ok: false, error: 'このアプリ（いきたい）のバックアップファイルではないようです。' };
  }
  if (d.version !== 1) return { ok: false, error: `対応していない版のファイルです（version: ${String(d.version)}）。` };

  const places: Place[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const raw of d.places) {
    const p = toPlace(raw);
    if (!p || seen.has(p.id)) {
      skipped++;
      continue;
    }
    seen.add(p.id);
    places.push(p);
  }
  return { ok: true, places, skipped };
}
