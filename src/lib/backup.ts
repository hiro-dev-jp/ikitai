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

/** ISO 形式の日時（例: 2026-12-20T09:00:00.000Z）だけ受け付け、toISOString の形にそろえる */
export function normIsoDateTime(v: unknown): string | null {
  if (!isStr(v) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** 行った日（YYYY-MM-DD）。2026-02-30 のような存在しない日付は受け付けない */
export function normDateOnly(v: unknown): string | null {
  if (!isStr(v)) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? v : null;
}

/** 1件分を検証する。必須項目が壊れていれば null（その件は取り込まない） */
function toPlace(raw: unknown): Place | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!isStr(r.id) || !r.id || !isStr(r.name) || !r.name.trim()) return null;
  if (!isCategory(r.category) || !isStatus(r.status)) return null;
  const createdAt = normIsoDateTime(r.createdAt);
  if (!createdAt) return null;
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
    visitedAt: normDateOnly(r.visitedAt),
    visitMemo: isStr(r.visitMemo) ? r.visitMemo : '',
    createdAt,
    updatedAt: normIsoDateTime(r.updatedAt) ?? createdAt,
    lastSuggestedAt: normIsoDateTime(r.lastSuggestedAt),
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
  if (d.version !== 1) return { ok: false, error: '対応していない版のバックアップファイルです。アプリを最新にしてから取り込んでください。' };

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
