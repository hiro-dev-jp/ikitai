import { api, ApiError, setAuthRequiredHandler } from './api';
import { applyRemote, currentWriteSeq, db, writtenAfter } from './db';
import { setSyncState } from './syncState';

const CURSOR_KEY = 'cursor';
const SYNCED_AT_KEY = 'syncedAt';

export type SyncResult = { ok: true } | { ok: false; reason: 'offline' | 'auth' | 'error'; message: string };

let running: Promise<SyncResult> | null = null;
let queued: Promise<SyncResult> | null = null;

/**
 * サーバーの差分を取りに行き、キャッシュを更新する。同時に2本は走らせない。
 * 取得中にまた呼ばれたら、いまの取得が終わったあとにもう1回取りに行く（取得中に起きた変更を取りこぼさない）。
 */
export function syncNow(): Promise<SyncResult> {
  if (!running) {
    running = doSync().finally(() => (running = null));
    return running;
  }
  if (!queued) {
    queued = running.then(() => {
      queued = null;
      return syncNow();
    });
  }
  return queued;
}

/** 最後に取得できた日時（まだなら null） */
export async function lastSyncedAt(): Promise<string | null> {
  return (await db.meta.get(SYNCED_AT_KEY))?.value ?? null;
}

async function doSync(): Promise<SyncResult> {
  if (!navigator.onLine) {
    setSyncState({ online: false });
    return { ok: false, reason: 'offline', message: 'オフラインです。' };
  }
  setSyncState({ syncing: true, online: true });
  const startSeq = currentWriteSeq();
  try {
    const cursor = (await db.meta.get(CURSOR_KEY))?.value ?? null;
    const res = await api.list(cursor);
    await db.transaction('rw', db.places, db.meta, async () => {
      if (cursor === null) {
        // 初回（全件）: サーバーにないものはキャッシュから消す。ただし取得を始めたあとにこの端末で書き込んだものは残す
        const ids = new Set(res.places.map((p) => p.id));
        const stale = (await db.places.toCollection().primaryKeys()).filter((id) => !ids.has(id) && !writtenAfter(id, startSeq));
        await db.places.bulkDelete(stale);
      }
      await applyRemote(res.places);
      // 反映が終わってから cursor を進める（途中で失敗したら、次回同じところから取り直す）
      if (res.cursor) await db.meta.put({ key: CURSOR_KEY, value: res.cursor });
      await db.meta.put({ key: SYNCED_AT_KEY, value: new Date().toISOString() });
    });
    setSyncState({ loaded: true, authRequired: false, error: '' });
    return { ok: true };
  } catch (err) {
    if (err instanceof ApiError && err.kind === 'offline') {
      const message = navigator.onLine ? 'サーバーに接続できませんでした。' : 'オフラインです。';
      setSyncState({ online: navigator.onLine, error: navigator.onLine ? message : '' });
      return { ok: false, reason: 'offline', message };
    }
    if (err instanceof ApiError && err.kind === 'auth') {
      setSyncState({ authRequired: true });
      return { ok: false, reason: 'auth', message: err.message };
    }
    console.error(err);
    const message = err instanceof ApiError ? err.message : '最新の内容を取得できませんでした。';
    setSyncState({ error: message });
    return { ok: false, reason: 'error', message };
  } finally {
    setSyncState({ syncing: false });
  }
}

let started = false;

/** 起動時・画面に戻ったとき・オンラインに戻ったときに差分を取る */
export function startSync() {
  if (started) return;
  started = true;
  setAuthRequiredHandler(() => setSyncState({ authRequired: true }));
  // キャッシュに一度でも取得済みの印があれば、オフラインでも「読み込み済み」として扱う
  db.meta
    .get(CURSOR_KEY)
    .then((c) => c && setSyncState({ loaded: true }))
    .catch(() => {});
  void syncNow();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow();
  });
  window.addEventListener('online', () => {
    setSyncState({ online: true });
    void syncNow();
  });
  window.addEventListener('offline', () => setSyncState({ online: false }));
}
