import type { Tab, View } from './nav';
import { RELOGIN_URL } from './api';
import { saveAllDrafts } from './drafts';

const KEY = 'ikitai:return-view';
const TABS: Tab[] = ['home', 'stock', 'add', 'history'];

/** いまの画面と未保存の入力を覚えてから、ログインし直す（Access のログイン画面を経由して戻ってくる） */
export function relogin(stack: View[]) {
  saveAllDrafts();
  try {
    sessionStorage.setItem(KEY, JSON.stringify(stack));
  } catch {
    // 覚えられなくてもログインはできる（戻り先がホームになるだけ）
  }
  window.location.assign(RELOGIN_URL);
}

let takenRaw: string | null | undefined;

/** ログインし直す前の画面を取り出す（sessionStorage からは消す。同じページ内で2回呼んでも同じ値） */
export function takeReturnStack(): View[] | null {
  if (takenRaw === undefined) {
    try {
      takenRaw = sessionStorage.getItem(KEY);
      sessionStorage.removeItem(KEY);
    } catch {
      takenRaw = null;
    }
  }
  const raw = takenRaw;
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
