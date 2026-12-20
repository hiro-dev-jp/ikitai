import { api, ApiError, setAuthRequiredHandler } from './api';
import { applyRemote, db } from './db';
import { setSyncState } from './syncState';

const CURSOR_KEY = 'cursor';
let running: Promise<void> | null = null;

/** サーバーの差分を取りに行き、キャッシュを更新する。同時に2本は走らせない */
export function syncNow(): Promise<void> {
  if (!running) running = doSync().finally(() => (running = null));
  return running;
}

async function doSync() {
  if (!navigator.onLine) {
    setSyncState({ online: false });
    return;
  }
  setSyncState({ syncing: true, online: true });
  try {
    const cursor = (await db.meta.get(CURSOR_KEY))?.value ?? null;
    const res = await api.list(cursor);
    if (cursor === null) {
      // 初回（全件）: サーバーにないものがキャッシュに残っていれば消す
      const ids = new Set(res.places.filter((p) => !p.deletedAt).map((p) => p.id));
      await db.transaction('rw', db.places, async () => {
        const stale = (await db.places.toCollection().primaryKeys()).filter((id) => !ids.has(id));
        await db.places.bulkDelete(stale);
      });
    }
    await applyRemote(res.places);
    if (res.cursor) await db.meta.put({ key: CURSOR_KEY, value: res.cursor });
    setSyncState({ loaded: true, authRequired: false, error: '' });
  } catch (err) {
    if (err instanceof ApiError && err.kind === 'offline') setSyncState({ online: navigator.onLine, error: navigator.onLine ? 'サーバーに接続できませんでした。' : '' });
    else if (err instanceof ApiError && err.kind === 'auth') setSyncState({ authRequired: true });
    else setSyncState({ error: err instanceof ApiError ? err.message : '最新の内容を取得できませんでした。' });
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
