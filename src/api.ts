import type { RemotePlace } from './types';

export type ApiErrorKind = 'offline' | 'auth' | 'conflict' | 'exists' | 'not_found' | 'invalid' | 'server';

const MESSAGES: Record<ApiErrorKind, string> = {
  offline: 'インターネットに接続できません。登録・編集・削除には接続が必要です。',
  auth: 'ログインの有効期限が切れました。画面上の「ログインし直す」から入り直してください。',
  conflict: '他の人が更新しました。再読み込みしてください。',
  exists: '同じデータがすでに保存されています。',
  not_found: 'この場所は他の人が削除したようです。',
  invalid: '入力内容を確認してください。',
  server: 'サーバーで問題が起きました。時間をおいてもう一度お試しください。',
};

/** API の失敗。message はそのまま画面に出せる日本語 */
export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    message = MESSAGES[kind],
    /** 409（競合）のときの、サーバー上の最新の内容 */
    readonly current?: RemotePlace,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** ログイン切れを知らせる先（画面上部の案内を出す） */
let onAuthRequired: () => void = () => {};
export function setAuthRequiredHandler(fn: () => void) {
  onAuthRequired = fn;
}

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

async function request<T>(method: string, path: string, body?: string): Promise<T> {
  if (isOffline()) throw new ApiError('offline');
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      body,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      // Access のログイン切れは、ログイン画面への転送（別ドメイン）で返ってくる。追いかけずに検知する
      redirect: 'manual',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('offline');
  }

  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
    onAuthRequired();
    throw new ApiError('auth');
  }
  const isJson = (res.headers.get('Content-Type') ?? '').includes('application/json');
  if (!isJson) {
    // 200 で HTML が返るのは、Access のログイン画面が返ってきたとき
    if (res.ok) {
      onAuthRequired();
      throw new ApiError('auth');
    }
    throw new ApiError('server');
  }
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.ok && data) return data as T;

  const message = typeof data?.message === 'string' ? data.message : undefined;
  if (res.status === 409 && data?.error === 'conflict') throw new ApiError('conflict', MESSAGES.conflict, data.current as RemotePlace);
  if (res.status === 409 && data?.error === 'exists') throw new ApiError('exists');
  if (res.status === 404) throw new ApiError('not_found');
  if (res.status === 400 || res.status === 409 || res.status === 413) throw new ApiError('invalid', message);
  throw new ApiError('server', message ?? MESSAGES.server);
}

/** 人が編集する項目（PUT では全部送る） */
export type EditableFields = Pick<RemotePlace, 'name' | 'url' | 'area' | 'category' | 'tags' | 'desire' | 'memo' | 'status' | 'visitedAt' | 'visitMemo'>;

export const api = {
  list: (since: string | null) =>
    request<{ places: RemotePlace[]; cursor: string | null }>('GET', `/api/places${since ? `?since=${encodeURIComponent(since)}` : ''}`),
  create: (body: EditableFields & { id: string }) =>
    request<{ place: RemotePlace }>('POST', '/api/places', JSON.stringify(body)).then((r) => r.place),
  update: (id: string, body: EditableFields & { version: number }) =>
    request<{ place: RemotePlace }>('PUT', `/api/places/${encodeURIComponent(id)}`, JSON.stringify(body)).then((r) => r.place),
  remove: (id: string, version: number) =>
    request<{ place: RemotePlace }>('DELETE', `/api/places/${encodeURIComponent(id)}?version=${version}`).then((r) => r.place),
  importBackup: (text: string) => request<{ added: number; existing: number; skipped: number }>('POST', '/api/import', text),
  /** かんたん登録: 文章・URL のページ・画像から場所の情報を読み取る（AIブリッジ形式の配列。保存はしない） */
  extract: (input: { text: string } | { url: string } | { image: string }) => request<unknown[]>('POST', '/api/extract', JSON.stringify(input)),
};

/** ログインし直す。Service Worker が扱わない /api/ 経由でページを開き直すと、Access のログイン画面が出る */
export const RELOGIN_URL = '/api/relogin';
