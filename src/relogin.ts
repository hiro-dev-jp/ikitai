import type { Tab, View } from './nav';
import { RELOGIN_URL } from './api';

const KEY = 'ikitai:return-view';
const TABS: Tab[] = ['home', 'stock', 'add', 'history'];

/** いまの画面を覚えてから、ログインし直す（Access のログイン画面を経由して戻ってくる） */
export function relogin(stack: View[]) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(stack));
  } catch {
    // 覚えられなくてもログインはできる（戻り先がホームになるだけ）
  }
  window.location.assign(RELOGIN_URL);
}

/** ログインし直す前の画面を取り出す（1回だけ） */
export function takeReturnStack(): View[] | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v) || v.length === 0 || v.length > 10) return null;
    const ok = v.every(
      (x) =>
        x &&
        typeof x === 'object' &&
        TABS.includes((x as View).tab) &&
        ((x as View).overlay === undefined ||
          (((x as View).overlay!.kind === 'detail' || (x as View).overlay!.kind === 'edit') && typeof (x as View).overlay!.id === 'string')),
    );
    return ok ? (v as View[]) : null;
  } catch {
    return null;
  }
}
