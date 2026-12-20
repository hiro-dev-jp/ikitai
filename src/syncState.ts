import { useSyncExternalStore } from 'react';

/** 画面上部の案内に使う同期の状態 */
export interface SyncState {
  online: boolean;
  syncing: boolean;
  /** 一度でもサーバーから取得できたか（キャッシュが空でも「まだ取得していない」と区別する） */
  loaded: boolean;
  authRequired: boolean;
  /** 最後の取得に失敗したときの説明（オフライン・ログイン切れ以外） */
  error: string;
}

let state: SyncState = {
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  syncing: false,
  loaded: false,
  authRequired: false,
  error: '',
};
const listeners = new Set<() => void>();

export const getSyncState = () => state;

export function setSyncState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(subscribe, getSyncState);
}
