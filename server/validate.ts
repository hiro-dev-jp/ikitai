import { isCategory, isStatus, isTag, type Category, type Desire, type Status, type Tag } from '../src/types';
import { normDateOnly } from '../src/lib/backup';

/** 登録・更新で受け付ける項目（人が編集できるものだけ。作成者・日時・version はサーバーが付ける） */
export interface PlaceInput {
  name: string;
  url: string;
  area: string;
  category: Category;
  tags: Tag[];
  desire: Desire;
  memo: string;
  status: Status;
  visitedAt: string | null;
  visitMemo: string;
}

export const LIMITS = { name: 200, url: 2048, area: 100, memo: 5000, visitMemo: 5000 } as const;

export type Validated<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * 登録・更新の入力を検証する。AIブリッジの取り込みと同じく、カテゴリ・タグ・状態は決まった値だけ。
 * 必須は場所名とカテゴリ。ほかは省略すると既定値になるが、型や値が違えばエラー。
 */
export function validatePlaceInput(body: unknown): Validated<PlaceInput> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, errors: ['送られた内容の形式が違います。'] };
  const b = body as Record<string, unknown>;
  const errors: string[] = [];

  const str = (key: string, label: string, max: number, fallback = ''): string => {
    const v = b[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'string') {
      errors.push(`${label}は文字で指定してください。`);
      return fallback;
    }
    if (v.length > max) errors.push(`${label}は${max}文字以内にしてください。`);
    return v;
  };

  const name = str('name', '場所名', LIMITS.name).trim();
  if (!name) errors.push('場所名は必須です。');

  const url = str('url', 'URL', LIMITS.url).trim();
  if (url && !isHttpUrl(url)) errors.push('URLは http:// か https:// で始まる形にしてください。');

  const area = str('area', 'エリア', LIMITS.area).trim();
  const memo = str('memo', 'メモ', LIMITS.memo);
  const visitMemo = str('visitMemo', '行った感想', LIMITS.visitMemo);

  if (b.category === undefined) errors.push('カテゴリは必須です。');
  else if (!isCategory(b.category)) errors.push('カテゴリが決まった値ではありません。');

  let tags: Tag[] = [];
  if (b.tags !== undefined) {
    if (!Array.isArray(b.tags)) errors.push('タグは配列で指定してください。');
    else if (!b.tags.every(isTag)) errors.push('タグに決まった値以外が含まれています。');
    else tags = [...new Set(b.tags as Tag[])];
  }

  let desire: Desire = 2;
  if (b.desire !== undefined) {
    if (b.desire === 1 || b.desire === 2 || b.desire === 3) desire = b.desire;
    else errors.push('行きたい度は 1〜3 で指定してください。');
  }

  let status: Status = '行きたい';
  if (b.status !== undefined) {
    if (isStatus(b.status)) status = b.status;
    else errors.push('状態が決まった値ではありません。');
  }

  let visitedAt: string | null = null;
  if (b.visitedAt !== undefined && b.visitedAt !== null && b.visitedAt !== '') {
    visitedAt = normDateOnly(b.visitedAt);
    if (!visitedAt) errors.push('行った日は YYYY-MM-DD の形で、実在する日付にしてください。');
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: { name, url, area, category: b.category as Category, tags, desire, memo, status, visitedAt, visitMemo },
  };
}

/** 更新・削除で送られる version（楽観ロック）。1以上の整数だけ */
export function parseVersion(v: unknown): number | null {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 ? n : null;
}
