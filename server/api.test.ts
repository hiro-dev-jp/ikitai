import { describe, expect, it } from 'vitest';
import type { RemotePlace } from '../src/types';
import { toBackupJson } from '../src/lib/backup';
import { clearKeyCache } from './auth';
import type { Env } from './env';
import { handleApi } from './router';
import { createTestD1 } from './testing/d1';
import { AUD_PROD, TEAM, createFakeAccess } from './testing/jwt';

const BASE = 'https://ikitai.pages.dev';

async function setup() {
  clearKeyCache();
  const access = await createFakeAccess();
  const env: Env = { DB: createTestD1(), ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD_PROD };
  let clock = new Date('2026-12-20T09:00:00.000Z');
  const tick = (ms = 1000) => (clock = new Date(clock.getTime() + ms));
  const setClock = (iso: string) => (clock = new Date(iso));
  const tokens = {
    a: await access.sign(access.validClaims('family-a@example.com')),
    b: await access.sign(access.validClaims('family-b@example.com')),
  };

  async function call(method: string, path: string, body?: unknown, who: keyof typeof tokens | null = 'a') {
    const headers: Record<string, string> = {};
    if (who) headers['Cf-Access-Jwt-Assertion'] = tokens[who];
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const req = new Request(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const res = await handleApi(req, env, { now: () => clock, keyFetcher: access.fetcher });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }
  return { call, tick, setClock, env };
}

const input = (over: Record<string, unknown> = {}) => ({
  name: 'こもれび食堂',
  url: 'https://example.com/komorebi',
  area: '駅前',
  category: 'グルメ',
  tags: ['子連れOK', '駐車場あり'],
  desire: 3,
  memo: 'ランチが人気',
  ...over,
});

describe('API: 認証', () => {
  it('認証情報がないリクエストはどの API も 401', async () => {
    const { call } = await setup();
    for (const [m, p] of [
      ['GET', '/api/places'],
      ['POST', '/api/places'],
      ['PUT', '/api/places/x'],
      ['DELETE', '/api/places/x'],
      ['POST', '/api/import'],
    ]) {
      expect((await call(m, p, m === 'GET' || m === 'DELETE' ? undefined : {}, null)).status).toBe(401);
    }
  });

  it('不正な JWT は 401', async () => {
    const { env } = await setup();
    const req = new Request(`${BASE}/api/places`, { headers: { 'Cf-Access-Jwt-Assertion': 'x.y.z' } });
    expect((await handleApi(req, env)).status).toBe(401);
  });
});

describe('API: 登録', () => {
  it('登録すると作成者・日時・version をサーバーが付ける', async () => {
    const { call } = await setup();
    const r = await call('POST', '/api/places', { ...input(), createdBy: 'someone@example.com', version: 99 });
    expect(r.status).toBe(201);
    const p = r.body.place as RemotePlace;
    expect(p).toMatchObject({
      name: 'こもれび食堂',
      category: 'グルメ',
      tags: ['子連れOK', '駐車場あり'],
      status: '行きたい',
      createdBy: 'family-a@example.com',
      updatedBy: 'family-a@example.com',
      createdAt: '2026-12-20T09:00:00.000Z',
      deletedAt: null,
      version: 1,
    });
    expect(p.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('端末が作った UUID をそのまま使う。同じ ID は 409', async () => {
    const { call } = await setup();
    const id = '0b7c2f5e-1d2a-4c3b-9e8f-123456789abc';
    expect((await call('POST', '/api/places', { ...input(), id })).body.place).toMatchObject({ id });
    expect((await call('POST', '/api/places', { ...input(), id })).status).toBe(409);
  });

  it('不正なカテゴリ・タグ・必須欠けは 400 で保存しない', async () => {
    const { call } = await setup();
    const bad = [
      input({ category: '温泉' }),
      input({ tags: ['子連れOK', 'ペット可'] }),
      input({ tags: '子連れOK' }),
      input({ name: '  ' }),
      { ...input(), category: undefined },
      input({ desire: 5 }),
      input({ status: '保留' }),
      input({ url: 'javascript:alert(1)' }),
      input({ visitedAt: '2026-02-30' }),
      input({ name: 'あ'.repeat(201) }),
      input({ id: 'not-a-uuid' }),
    ];
    for (const b of bad) expect((await call('POST', '/api/places', b)).status).toBe(400);
    expect((await call('POST', '/api/places', '{ broken')).status).toBe(400);
    expect(((await call('GET', '/api/places')).body.places as unknown[]).length).toBe(0);
  });
});

describe('API: 更新と version 競合', () => {
  it('version が合えば更新して +1、更新者は送った人', async () => {
    const { call, tick } = await setup();
    const created = (await call('POST', '/api/places', input())).body.place as RemotePlace;
    tick();
    const r = await call('PUT', `/api/places/${created.id}`, { ...input({ memo: '夜もやっている' }), version: 1 }, 'b');
    expect(r.status).toBe(200);
    expect(r.body.place).toMatchObject({
      memo: '夜もやっている',
      version: 2,
      createdBy: 'family-a@example.com',
      updatedBy: 'family-b@example.com',
      updatedAt: '2026-12-20T09:00:01.000Z',
    });
  });

  it('古い version は 409 で、データは変わらない', async () => {
    const { call, tick } = await setup();
    const created = (await call('POST', '/api/places', input())).body.place as RemotePlace;
    tick();
    await call('PUT', `/api/places/${created.id}`, { ...input({ memo: 'Aの編集' }), version: 1 }, 'a');
    tick();
    const r = await call('PUT', `/api/places/${created.id}`, { ...input({ memo: 'Bの編集' }), version: 1 }, 'b');
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('conflict');
    expect(r.body.message).toBe('他の人が更新しました。再読み込みしてください。');
    expect(r.body.current).toMatchObject({ memo: 'Aの編集', version: 2 });
    const before = (await call('GET', '/api/places')).body.places as RemotePlace[];
    tick();
    // 中身・状態・タグまで変えた競合リクエストを、別の人・別の時刻で送っても、行はまるごと変わらない
    const again = await call(
      'PUT',
      `/api/places/${created.id}`,
      { ...input({ name: '別名', memo: 'Bの再編集', tags: [], status: '見送り' }), version: 1 },
      'b',
    );
    expect(again.status).toBe(409);
    const after = (await call('GET', '/api/places')).body.places as RemotePlace[];
    expect(after).toEqual(before);
    expect(after[0]).toMatchObject({ memo: 'Aの編集', version: 2, updatedBy: 'family-a@example.com' });
  });

  it('version なし・不正な入力・ない ID・削除済みは更新しない', async () => {
    const { call } = await setup();
    const created = (await call('POST', '/api/places', input())).body.place as RemotePlace;
    expect((await call('PUT', `/api/places/${created.id}`, input())).status).toBe(400);
    expect((await call('PUT', `/api/places/${created.id}`, { ...input({ category: '温泉' }), version: 1 })).status).toBe(400);
    expect((await call('PUT', '/api/places/0b7c2f5e-1d2a-4c3b-9e8f-000000000000', { ...input(), version: 1 })).status).toBe(404);
    await call('DELETE', `/api/places/${created.id}`);
    expect((await call('PUT', `/api/places/${created.id}`, { ...input(), version: 2 })).status).toBe(404);
  });
});

describe('API: 削除', () => {
  it('削除はフラグを立てるだけで、version も上がる', async () => {
    const { call, tick } = await setup();
    const created = (await call('POST', '/api/places', input())).body.place as RemotePlace;
    tick();
    const r = await call('DELETE', `/api/places/${created.id}?version=1`, undefined, 'b');
    expect(r.status).toBe(200);
    expect(r.body.place).toMatchObject({ deletedAt: '2026-12-20T09:00:01.000Z', version: 2, updatedBy: 'family-b@example.com' });
    expect((await call('DELETE', `/api/places/${created.id}`)).status).toBe(404);
  });

  it('version 付きの削除で食い違えば 409 で、消さない', async () => {
    const { call, tick } = await setup();
    const created = (await call('POST', '/api/places', input())).body.place as RemotePlace;
    tick();
    await call('PUT', `/api/places/${created.id}`, { ...input({ memo: '更新' }), version: 1 });
    const before = (await call('GET', '/api/places')).body.places as RemotePlace[];
    tick();
    const r = await call('DELETE', `/api/places/${created.id}?version=1`, undefined, 'b');
    expect(r.status).toBe(409);
    const after = (await call('GET', '/api/places')).body.places as RemotePlace[];
    expect(after).toEqual(before);
    expect(after[0].deletedAt).toBeNull();
  });
});

describe('API: 差分取得', () => {
  it('since 以降の更新と削除フラグだけが返る', async () => {
    const { call, tick } = await setup();
    const old = (await call('POST', '/api/places', input({ name: 'そよかぜカフェ', category: 'カフェ' }))).body.place as RemotePlace;
    tick();
    const toDelete = (await call('POST', '/api/places', input({ name: 'ひだまり公園', category: '公園' }))).body.place as RemotePlace;
    tick(60_000);
    const since = '2026-12-20T09:01:00.000Z';
    tick();
    await call('POST', '/api/places', input({ name: 'もくもくキッズランド', category: '室内遊び' }));
    await call('DELETE', `/api/places/${toDelete.id}`);

    const r = await call('GET', `/api/places?since=${encodeURIComponent(since)}`);
    const places = r.body.places as RemotePlace[];
    expect(places.map((p) => p.name).sort()).toEqual(['ひだまり公園', 'もくもくキッズランド']);
    expect(places.find((p) => p.id === toDelete.id)?.deletedAt).not.toBeNull();
    expect(places.some((p) => p.id === old.id)).toBe(false);
    // 次回の since は、返った中で最も新しい updated_at
    expect(r.body.cursor).toBe(places.map((p) => p.updatedAt).sort().at(-1));
  });

  it('since と同じ時刻の更新も取りこぼさない', async () => {
    const { call } = await setup();
    await call('POST', '/api/places', input());
    const r = await call('GET', `/api/places?since=${encodeURIComponent('2026-12-20T09:00:00.000Z')}`);
    expect((r.body.places as unknown[]).length).toBe(1);
  });

  it('遅れて反映された書き込みも、先に取得した cursor 以降として届く', async () => {
    const { call, setClock } = await setup();
    // B の書き込みが 09:05 に反映され、ある端末がそこまでを取得した
    setClock('2026-12-20T09:05:00.000Z');
    await call('POST', '/api/places', input({ name: 'そよかぜカフェ', category: 'カフェ' }));
    const first = await call('GET', '/api/places');
    const cursor = first.body.cursor as string;
    expect(cursor).toBe('2026-12-20T09:05:00.000Z');
    // A の書き込みは 09:01 に始まっていたが、反映はそのあと（リクエスト時刻のほうが古い）
    setClock('2026-12-20T09:01:00.000Z');
    const late = (await call('POST', '/api/places', input({ name: 'ゆうやけパン屋' }))).body.place as RemotePlace;
    expect(late.updatedAt >= cursor).toBe(true);
    const next = await call('GET', `/api/places?since=${encodeURIComponent(cursor)}`);
    expect((next.body.places as RemotePlace[]).map((p) => p.name)).toContain('ゆうやけパン屋');
  });

  it('since が日時でなければ 400', async () => {
    const { call } = await setup();
    expect((await call('GET', '/api/places?since=yesterday')).status).toBe(400);
  });
});

describe('API: 取り込み（移行）', () => {
  const backupPlace = (id: string, name: string) => ({
    id,
    name,
    url: '',
    area: '湖畔',
    category: 'カフェ' as const,
    tags: ['雨の日OK' as const],
    desire: 2 as const,
    memo: '',
    status: '行った' as const,
    visitedAt: '2026-11-03',
    visitMemo: 'よかった',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-11-03T00:00:00.000Z',
    lastSuggestedAt: null,
  });

  it('既存の ID は上書きせず、新しいものだけ足す', async () => {
    const { call, tick } = await setup();
    const id = '0b7c2f5e-1d2a-4c3b-9e8f-aaaaaaaaaaaa';
    await call('POST', '/api/places', { ...input({ name: 'サーバー側の名前' }), id });
    tick();
    const json = toBackupJson([backupPlace(id, 'ファイル側の名前'), backupPlace('p-legacy-2', 'ゆうやけパン屋')]);
    const r = await call('POST', '/api/import', json, 'b');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ added: 1, existing: 1, skipped: 0 });

    const all = (await call('GET', '/api/places')).body.places as RemotePlace[];
    expect(all.find((p) => p.id === id)?.name).toBe('サーバー側の名前');
    expect(all.find((p) => p.id === 'p-legacy-2')).toMatchObject({
      name: 'ゆうやけパン屋',
      status: '行った',
      visitedAt: '2026-11-03',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-12-20T09:00:01.000Z',
      createdBy: 'family-b@example.com',
      version: 1,
    });
  });

  it('同じファイルを2回取り込んでも増えない', async () => {
    const { call } = await setup();
    const json = toBackupJson([backupPlace('p1', 'こもれび食堂')]);
    await call('POST', '/api/import', json);
    expect((await call('POST', '/api/import', json)).body).toEqual({ added: 0, existing: 1, skipped: 0 });
  });

  it('行きたいのバックアップでなければ 400', async () => {
    const { call } = await setup();
    expect((await call('POST', '/api/import', { app: 'other', places: [] })).status).toBe(400);
  });
});

describe('API: ログインし直し', () => {
  it('ログイン済みならアプリの最初の画面へ戻す。未ログインは 401', async () => {
    const { env } = await setup();
    const access = await createFakeAccess();
    clearKeyCache();
    const ok = await handleApi(
      new Request(`${BASE}/api/relogin`, { headers: { 'Cf-Access-Jwt-Assertion': await access.sign(access.validClaims()) } }),
      env,
      { keyFetcher: access.fetcher },
    );
    expect(ok.status).toBe(302);
    expect(ok.headers.get('Location')).toBe('/');
    expect((await handleApi(new Request(`${BASE}/api/relogin`), env, { keyFetcher: access.fetcher })).status).toBe(401);
  });
});

describe('API: その他', () => {
  it('ない API は 404、対応していない操作は 405', async () => {
    const { call } = await setup();
    expect((await call('GET', '/api/unknown')).status).toBe(404);
    expect((await call('DELETE', '/api/places')).status).toBe(405);
  });
});
