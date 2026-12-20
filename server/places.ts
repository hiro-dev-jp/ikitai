import type { RemotePlace } from '../src/types';
import { isCategory, isStatus, isTag } from '../src/types';
import { normIsoDateTime, parseBackup } from '../src/lib/backup';
import { error, json } from './http';
import { isUuid, parseVersion, validatePlaceInput, type PlaceInput } from './validate';

interface Row {
  id: string;
  name: string;
  url: string;
  area: string;
  category: string;
  tags: string;
  desire: number;
  memo: string;
  status: string;
  visited_at: string | null;
  visit_memo: string;
  created_at: string;
  updated_at: string;
  created_by: string;
  updated_by: string;
  deleted_at: string | null;
  version: number;
}

function parseTags(s: string): RemotePlace['tags'] {
  try {
    const v: unknown = JSON.parse(s);
    return Array.isArray(v) ? v.filter(isTag) : [];
  } catch {
    return [];
  }
}

export function toRemote(r: Row): RemotePlace {
  return {
    id: r.id,
    name: r.name,
    url: r.url,
    area: r.area,
    category: isCategory(r.category) ? r.category : 'その他',
    tags: parseTags(r.tags),
    desire: r.desire === 1 || r.desire === 3 ? r.desire : 2,
    memo: r.memo,
    status: isStatus(r.status) ? r.status : '行きたい',
    visitedAt: r.visited_at,
    visitMemo: r.visit_memo,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    createdBy: r.created_by,
    updatedBy: r.updated_by,
    deletedAt: r.deleted_at,
    version: r.version,
  };
}

/**
 * 書き込みに付ける更新日時。リクエストの時刻が、すでに保存されている最新の updated_at より前なら、そちらにそろえる。
 * 書き込みと同じ SQL の中で決まるので、遅れて反映された書き込みが、先に差分取得した人の since より前の時刻になることがない。
 */
const STAMP = "MAX(?, COALESCE((SELECT MAX(updated_at) FROM places), ''))";

async function getRow(db: D1Database, id: string): Promise<Row | null> {
  return db.prepare('SELECT * FROM places WHERE id = ?').bind(id).first<Row>();
}

async function readJson(request: Request): Promise<{ ok: true; body: unknown } | { ok: false; res: Response }> {
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return { ok: false, res: error(400, 'bad_json', '送られた内容を JSON として読めませんでした。') };
  }
}

const invalid = (errors: string[]) => error(400, 'invalid', errors.join(' '), { errors });

/** GET /api/places?since= 。since 以降に更新・削除されたものを返す（since なしは全件。削除済みも含む） */
export async function listPlaces(db: D1Database, url: URL): Promise<Response> {
  const sinceRaw = url.searchParams.get('since');
  let rows: Row[];
  if (sinceRaw !== null) {
    const since = normIsoDateTime(sinceRaw);
    if (!since) return error(400, 'invalid', 'since は ISO 形式の日時で指定してください。');
    // 同じ時刻の更新を取りこぼさないよう「以上」で返す（重複は受け取る側で上書きされるだけ）
    rows = (await db.prepare('SELECT * FROM places WHERE updated_at >= ? ORDER BY updated_at').bind(since).all<Row>()).results;
  } else {
    rows = (await db.prepare('SELECT * FROM places ORDER BY updated_at').all<Row>()).results;
  }
  // 次回の since に使う値。返した中で最も新しい updated_at（なければ受け取った since のまま）
  const cursor = rows.length ? rows[rows.length - 1].updated_at : (sinceRaw !== null ? normIsoDateTime(sinceRaw) : null);
  return json({ places: rows.map(toRemote), cursor });
}

const inputParams = (v: PlaceInput) => [
  v.name,
  v.url,
  v.area,
  v.category,
  JSON.stringify(v.tags),
  v.desire,
  v.memo,
  v.status,
  v.visitedAt,
  v.visitMemo,
];

/** POST /api/places 。id は端末が作った UUID を使ってよい（なければサーバーで作る） */
export async function createPlace(db: D1Database, request: Request, email: string, now: Date): Promise<Response> {
  const read = await readJson(request);
  if (!read.ok) return read.res;
  const v = validatePlaceInput(read.body);
  if (!v.ok) return invalid(v.errors);

  const rawId = (read.body as Record<string, unknown>).id;
  if (rawId !== undefined && !isUuid(rawId)) return invalid(['id の形式が違います。']);
  const id = (rawId as string | undefined)?.toLowerCase() ?? crypto.randomUUID();
  const iso = now.toISOString();

  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO places
       (id, name, url, area, category, tags, desire, memo, status, visited_at, visit_memo,
        created_at, updated_at, created_by, updated_by, deleted_at, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${STAMP}, ?, ?, NULL, 1)
       RETURNING *`,
    )
    .bind(id, ...inputParams(v.value), iso, iso, email, email)
    .first<Row>();
  if (!res) return error(409, 'exists', '同じ ID の場所がすでにあります。');
  return json({ place: toRemote(res) }, 201);
}

const conflict = (row: Row) =>
  error(409, 'conflict', '他の人が更新しました。再読み込みしてください。', { current: toRemote(row) });
const notFound = () => error(404, 'not_found', 'この場所は見つかりません（削除された可能性があります）。');

/** PUT /api/places/:id 。version が今のものと違えば 409 で、データは変えない */
export async function updatePlace(db: D1Database, request: Request, id: string, email: string, now: Date): Promise<Response> {
  const read = await readJson(request);
  if (!read.ok) return read.res;
  const version = parseVersion((read.body as Record<string, unknown> | null)?.version);
  const v = validatePlaceInput(read.body);
  const errors = v.ok ? [] : [...v.errors];
  if (version === null) errors.push('version（1以上の整数）が必要です。');
  if (!v.ok || errors.length) return invalid(errors);

  const res = await db
    .prepare(
      `UPDATE places SET name = ?, url = ?, area = ?, category = ?, tags = ?, desire = ?, memo = ?, status = ?,
              visited_at = ?, visit_memo = ?, updated_at = ${STAMP}, updated_by = ?, version = version + 1
       WHERE id = ? AND version = ? AND deleted_at IS NULL
       RETURNING *`,
    )
    .bind(...inputParams(v.value), now.toISOString(), email, id, version)
    .first<Row>();
  // 更新できたときは、その UPDATE 自身が返した行をそのまま返す（後から別の操作が入っても混ざらない）
  if (res) return json({ place: toRemote(res) });
  const row = await getRow(db, id);
  if (!row || row.deleted_at) return notFound();
  return conflict(row);
}

/** DELETE /api/places/:id?version= 。消さずに削除フラグを立てる。version を付けたときは食い違いで 409 */
export async function deletePlace(db: D1Database, url: URL, id: string, email: string, now: Date): Promise<Response> {
  const rawVersion = url.searchParams.get('version');
  const version = rawVersion === null ? null : parseVersion(rawVersion);
  if (rawVersion !== null && version === null) return invalid(['version は1以上の整数で指定してください。']);
  const iso = now.toISOString();

  const set = `UPDATE places SET deleted_at = ?, updated_at = ${STAMP}, updated_by = ?, version = version + 1`;
  const res = await (version === null
    ? db.prepare(`${set} WHERE id = ? AND deleted_at IS NULL RETURNING *`).bind(iso, iso, email, id)
    : db.prepare(`${set} WHERE id = ? AND version = ? AND deleted_at IS NULL RETURNING *`).bind(iso, iso, email, id, version)
  ).first<Row>();
  if (res) return json({ place: toRemote(res) });
  const row = await getRow(db, id);
  if (!row || row.deleted_at) return notFound();
  return conflict(row);
}

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
const IMPORT_CHUNK = 50;

/**
 * POST /api/import 。端末内版のバックアップ JSON を取り込む（移行用）。
 * 同じ ID がすでにあれば（削除済みでも）上書きしない。壊れた件は飛ばして数える。
 */
export async function importBackup(db: D1Database, request: Request, email: string, now: Date): Promise<Response> {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > IMPORT_MAX_BYTES) {
    return error(413, 'too_large', 'ファイルが大きすぎます（5MBまで）。');
  }
  const parsed = parseBackup(text);
  if (!parsed.ok) return error(400, 'invalid', parsed.error);

  const iso = now.toISOString();
  let added = 0;
  for (let i = 0; i < parsed.places.length; i += IMPORT_CHUNK) {
    const stmts = parsed.places.slice(i, i + IMPORT_CHUNK).map((p) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO places
           (id, name, url, area, category, tags, desire, memo, status, visited_at, visit_memo,
            created_at, updated_at, created_by, updated_by, deleted_at, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${STAMP}, ?, ?, NULL, 1)`,
        )
        // 更新日時は取り込んだ時刻にする（他の端末の差分取得で確実に届くように）
        .bind(p.id, p.name, p.url, p.area, p.category, JSON.stringify(p.tags), p.desire, p.memo, p.status, p.visitedAt, p.visitMemo, p.createdAt, iso, email, email),
    );
    const results = await db.batch(stmts);
    added += results.reduce((n, r) => n + (r.meta.changes ? 1 : 0), 0);
  }
  return json({ added, existing: parsed.places.length - added, skipped: parsed.skipped });
}
