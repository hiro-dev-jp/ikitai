import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, setAuthRequiredHandler } from './api';

const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function mockFetch(res: Response | Error) {
  const fn = vi.fn(async () => {
    if (res instanceof Error) throw res;
    return res;
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

async function errorOf(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error('エラーになりませんでした');
}

const body = { name: 'こもれび食堂', url: '', area: '', category: 'グルメ' as const, tags: [], desire: 2 as const, memo: '', status: '行きたい' as const, visitedAt: null, visitMemo: '' };

afterEach(() => {
  vi.unstubAllGlobals();
  setAuthRequiredHandler(() => {});
});

describe('api', () => {
  it('オフラインなら通信せずに「接続が必要」', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const f = mockFetch(jsonRes(200, {}));
    const e = await errorOf(api.create({ ...body, id: 'x' }));
    expect(e.kind).toBe('offline');
    expect(e.message).toContain('接続が必要');
    expect(f).not.toHaveBeenCalled();
  });

  it('通信できなければ offline', async () => {
    mockFetch(new TypeError('Failed to fetch'));
    expect((await errorOf(api.list(null))).kind).toBe('offline');
  });

  it('409 の競合は、最新の内容つきで conflict', async () => {
    const current = { id: 'p1', version: 3 };
    mockFetch(jsonRes(409, { error: 'conflict', message: '…', current }));
    const e = await errorOf(api.update('p1', { ...body, version: 2 }));
    expect(e.kind).toBe('conflict');
    expect(e.message).toBe('他の人が更新しました。再読み込みしてください。');
    expect(e.current).toEqual(current);
  });

  it('ログイン切れ（401・ログイン画面への転送・HTML）は auth で、案内を出す', async () => {
    const onAuth = vi.fn();
    setAuthRequiredHandler(onAuth);
    mockFetch(jsonRes(401, { error: 'unauthorized' }));
    expect((await errorOf(api.list(null))).kind).toBe('auth');
    // redirect: 'manual' で転送を受けたときの形
    const redirected = new Response(null, { status: 200 });
    Object.defineProperty(redirected, 'type', { value: 'opaqueredirect' });
    mockFetch(redirected);
    expect((await errorOf(api.list(null))).kind).toBe('auth');
    mockFetch(new Response('<html>login</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    expect((await errorOf(api.list(null))).kind).toBe('auth');
    expect(onAuth).toHaveBeenCalledTimes(3);
  });

  it('登録で同じ ID がすでにあれば exists（保存し直しの判定に使う）', async () => {
    mockFetch(jsonRes(409, { error: 'exists', message: '同じ ID の場所がすでにあります。' }));
    expect((await errorOf(api.create({ ...body, id: 'x' }))).kind).toBe('exists');
  });

  it('400 はサーバーの説明をそのまま出す。404 は削除済み', async () => {
    mockFetch(jsonRes(400, { error: 'invalid', message: 'カテゴリが決まった値ではありません。' }));
    expect((await errorOf(api.create({ ...body, id: 'x' }))).message).toBe('カテゴリが決まった値ではありません。');
    mockFetch(jsonRes(404, { error: 'not_found' }));
    expect((await errorOf(api.remove('x', 1))).kind).toBe('not_found');
  });

  it('差分取得は since を付けて呼ぶ', async () => {
    const f = mockFetch(jsonRes(200, { places: [], cursor: null }));
    await api.list('2026-12-20T09:00:00.000Z');
    expect(f).toHaveBeenCalledWith('/api/places?since=2026-12-20T09%3A00%3A00.000Z', expect.objectContaining({ method: 'GET', redirect: 'manual' }));
  });
});
