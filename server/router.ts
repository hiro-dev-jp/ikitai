import { authenticate, type KeyFetcher } from './auth';
import type { Fetcher } from './fetchPage';
import type { Env } from './env';
import { error } from './http';
import { handleExtract } from './extract';
import { createPlace, deletePlace, importBackup, listPlaces, updatePlace } from './places';

export interface ApiDeps {
  now?: () => Date;
  keyFetcher?: KeyFetcher;
  /** かんたん登録の URL 入力でページを取る（テストで差し替える） */
  fetchUrl?: Fetcher;
}

/** /api/* の入口。どの API も、先に Access のログインを確かめてから処理する */
export async function handleApi(request: Request, env: Env, deps: ApiDeps = {}): Promise<Response> {
  const auth = await authenticate(request, env, deps.keyFetcher);
  if (auth instanceof Response) return auth;
  const { email } = auth;

  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '');
  const now = (deps.now ?? (() => new Date()))();
  const method = request.method.toUpperCase();
  const db = env.DB;

  try {
    if (path === 'places') {
      if (method === 'GET') return await listPlaces(db, url);
      if (method === 'POST') return await createPlace(db, request, email, now);
      return error(405, 'method_not_allowed', 'この操作はできません。');
    }
    const m = /^places\/([^/]+)$/.exec(path);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (method === 'PUT') return await updatePlace(db, request, id, email, now);
      if (method === 'DELETE') return await deletePlace(db, url, id, email, now);
      return error(405, 'method_not_allowed', 'この操作はできません。');
    }
    // ログインし直し用: ここまで来られた＝Access のログインが済んでいるので、アプリの最初の画面へ戻す
    if (path === 'relogin') {
      if (method === 'GET') return new Response(null, { status: 302, headers: { Location: '/', 'Cache-Control': 'no-store' } });
      return error(405, 'method_not_allowed', 'この操作はできません。');
    }
    if (path === 'import') {
      if (method === 'POST') return await importBackup(db, request, email, now);
      return error(405, 'method_not_allowed', 'この操作はできません。');
    }
    // かんたん登録: 文章から場所の情報を読み取る（Workers AI）。結果は保存せず、確認フォームへ返すだけ
    if (path === 'extract') {
      if (method === 'POST') return await handleExtract(env, request, email, now, deps.fetchUrl);
      return error(405, 'method_not_allowed', 'この操作はできません。');
    }
    return error(404, 'not_found', 'その API はありません。');
  } catch (e) {
    console.error('api error', e);
    return error(500, 'server_error', 'サーバーで問題が起きました。時間をおいてもう一度試してください。');
  }
}
