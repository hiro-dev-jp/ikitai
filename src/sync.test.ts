import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api';
import { addPlace, applyRemote, db, livePlaces, savePlace } from './db';
import { syncNow } from './sync';
import type { RemotePlace } from './types';

const remote = (id: string, over: Partial<RemotePlace> = {}): RemotePlace => ({
  id,
  name: `場所${id}`,
  url: '',
  area: '',
  category: 'その他',
  tags: [],
  desire: 2,
  memo: '',
  status: '行きたい',
  visitedAt: null,
  visitMemo: '',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  createdBy: 'family-a@example.com',
  updatedBy: 'family-a@example.com',
  deletedAt: null,
  version: 1,
  ...over,
});

/** 外から resolve できる Promise（応答の順番をテストで決めるため） */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(async () => {
  vi.stubGlobal('navigator', { onLine: true });
  await db.places.clear();
  await db.meta.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('キャッシュの反映順', () => {
  it('削除が反映されたあとに、削除前の古い応答が届いても復活しない', async () => {
    await applyRemote([remote('a', { version: 2, deletedAt: '2026-12-20T00:00:00.000Z' })]);
    await applyRemote([remote('a', { version: 1, memo: '古い応答' })]);
    expect(await livePlaces()).toEqual([]);
  });

  it('409 で届いた最新の内容より古い同期の応答が、あとから来ても巻き戻さない', async () => {
    await applyRemote([remote('a', { version: 3, memo: '最新' })]);
    await applyRemote([remote('a', { version: 2, memo: '古い' })]);
    expect((await livePlaces())[0].memo).toBe('最新');
  });
});

describe('差分同期', () => {
  it('初回の全件取得中にこの端末で登録した場所は、全件の応答に入っていなくても消さない', async () => {
    const list = deferred<{ places: RemotePlace[]; cursor: string | null }>();
    vi.spyOn(api, 'list').mockReturnValueOnce(list.promise);
    vi.spyOn(api, 'create').mockImplementation(async (b) => remote(b.id, { name: b.name, updatedAt: '2026-12-20T00:00:05.000Z' }));

    const syncing = syncNow();
    await addPlace({ name: 'こもれび食堂', url: '', area: '', category: 'グルメ', tags: [], desire: 2, memo: '' }, 'new-1');
    // 全件の応答は、登録より前の時点の内容（new-1 を含まない）
    list.resolve({ places: [remote('old-1')], cursor: '2026-12-20T00:00:00.000Z' });
    await syncing;

    expect((await livePlaces()).map((p) => p.id).sort()).toEqual(['new-1', 'old-1']);
  });

  it('初回の全件取得では、サーバーにないキャッシュは消す', async () => {
    await db.places.put({ ...remote('ghost'), lastSuggestedAt: null });
    vi.spyOn(api, 'list').mockResolvedValueOnce({ places: [remote('a')], cursor: '2026-12-01T00:00:00.000Z' });
    await syncNow();
    expect((await livePlaces()).map((p) => p.id)).toEqual(['a']);
  });

  it('取得中に呼ばれたら、終わったあとにもう1回取りに行く（2回目は cursor 付き）', async () => {
    const first = deferred<{ places: RemotePlace[]; cursor: string | null }>();
    const list = vi
      .spyOn(api, 'list')
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ places: [remote('b', { updatedAt: '2026-12-20T00:00:09.000Z' })], cursor: '2026-12-20T00:00:09.000Z' });

    const a = syncNow();
    const b = syncNow(); // 取り込み後などに呼ばれた想定
    first.resolve({ places: [remote('a')], cursor: '2026-12-20T00:00:00.000Z' });
    await a;
    await b;

    expect(list).toHaveBeenCalledTimes(2);
    expect(list.mock.calls[1][0]).toBe('2026-12-20T00:00:00.000Z');
    expect((await livePlaces()).map((p) => p.id).sort()).toEqual(['a', 'b']);
  });

  it('反映に失敗したら cursor を進めない', async () => {
    await db.meta.put({ key: 'cursor', value: '2026-12-19T00:00:00.000Z' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // id のない壊れたデータでキャッシュへの書き込みを失敗させる
    vi.spyOn(api, 'list').mockResolvedValueOnce({ places: [{ ...remote('x'), id: undefined as unknown as string }], cursor: '2026-12-20T00:00:00.000Z' });
    const r = await syncNow();
    expect(r.ok).toBe(false);
    expect((await db.meta.get('cursor'))?.value).toBe('2026-12-19T00:00:00.000Z');
  });

  it('オフラインなら取りに行かず、結果で知らせる', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const list = vi.spyOn(api, 'list');
    expect(await syncNow()).toMatchObject({ ok: false, reason: 'offline' });
    expect(list).not.toHaveBeenCalled();
  });
});

describe('書き込み', () => {
  it('登録の応答が届かず保存し直したとき、同じ ID がサーバーにあれば二重登録せず成功にする', async () => {
    const create = vi.spyOn(api, 'create').mockRejectedValueOnce(new ApiError('exists'));
    vi.spyOn(api, 'list').mockResolvedValueOnce({ places: [remote('same-id', { name: 'こもれび食堂' })], cursor: '2026-12-01T00:00:00.000Z' });
    const id = await addPlace({ name: 'こもれび食堂', url: '', area: '', category: 'グルメ', tags: [], desire: 2, memo: '' }, 'same-id');
    expect(id).toBe('same-id');
    expect(create).toHaveBeenCalledTimes(1);
    expect((await livePlaces()).length).toBe(1);
  });

  it('更新は編集を始めたときの version で送り、409 ならキャッシュを最新にしてから知らせる', async () => {
    await applyRemote([remote('a', { version: 1 })]);
    const base = (await livePlaces())[0];
    const current = remote('a', { version: 2, memo: '他の人の更新' });
    const update = vi.spyOn(api, 'update').mockRejectedValueOnce(new ApiError('conflict', undefined, current));
    await expect(savePlace(base, { memo: '自分の更新' })).rejects.toMatchObject({ kind: 'conflict' });
    expect(update.mock.calls[0][1]).toMatchObject({ version: 1, memo: '自分の更新' });
    expect((await livePlaces())[0]).toMatchObject({ version: 2, memo: '他の人の更新' });
  });

  it('他の人が削除済みなら（404）、削除済みの印にして画面から消す', async () => {
    await applyRemote([remote('a')]);
    const base = (await livePlaces())[0];
    vi.spyOn(api, 'update').mockRejectedValueOnce(new ApiError('not_found'));
    await expect(savePlace(base, { memo: 'x' })).rejects.toMatchObject({ kind: 'not_found' });
    expect(await livePlaces()).toEqual([]);
    // 削除前の古い応答が来ても戻らない
    await applyRemote([remote('a', { version: 1 })]);
    expect(await livePlaces()).toEqual([]);
  });
});
