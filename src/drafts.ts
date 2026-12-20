import { useEffect, useRef } from 'react';

/**
 * ログインし直すとページを開き直すので、未保存の入力を sessionStorage に一時保存して、戻ってきたら復元する。
 * 画面ごとに「いまの下書きを返す関数」を登録しておき、ログインし直す直前にまとめて保存する。
 */
const PREFIX = 'ikitai:draft:';
type Saver = () => { key: string; value: unknown } | null;
const savers = new Set<Saver>();

export function saveAllDrafts() {
  for (const saver of savers) {
    const d = saver();
    if (!d) continue;
    try {
      sessionStorage.setItem(PREFIX + d.key, JSON.stringify(d.value));
    } catch {
      // 保存できなくてもログインし直すことはできる
    }
  }
}

// 取り出した値はページを開いている間だけ覚えておく（開発時の StrictMode で初期化が2回呼ばれても同じ値を返す）
const taken = new Map<string, unknown>();

/** 保存しておいた下書きを取り出す（sessionStorage からは消す）。check で形を確かめ、合わなければ捨てる */
export function takeDraft<T>(key: string, check: (v: unknown) => v is T): T | null {
  if (!taken.has(key)) {
    let v: unknown = null;
    try {
      const raw = sessionStorage.getItem(PREFIX + key);
      sessionStorage.removeItem(PREFIX + key);
      v = raw ? JSON.parse(raw) : null;
    } catch {
      v = null;
    }
    taken.set(key, v);
  }
  const v = taken.get(key);
  return check(v) ? v : null;
}

/** 復元した下書きを使い終わったら呼ぶ（同じ画面を開き直したときに古い下書きが戻らないように） */
export function forgetDraft(key: string) {
  taken.set(key, null);
}

/** 画面が表示されている間だけ、下書きの保存関数を登録する */
export function useDraftSaver(saver: Saver) {
  const ref = useRef(saver);
  ref.current = saver;
  useEffect(() => {
    const fn: Saver = () => ref.current();
    savers.add(fn);
    return () => {
      savers.delete(fn);
    };
  }, []);
}
