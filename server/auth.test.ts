import { beforeEach, describe, expect, it } from 'vitest';
import { authenticate, clearKeyCache, normTeamDomain, verifyAccessJwt } from './auth';
import type { Env } from './env';
import { AUD_PREVIEW, AUD_PROD, TEAM, createFakeAccess } from './testing/jwt';

const opts = (fetcher: Parameters<typeof verifyAccessJwt>[1]['fetcher']) => ({
  teamDomain: TEAM,
  audiences: [AUD_PROD, AUD_PREVIEW],
  fetcher,
});

describe('verifyAccessJwt', () => {
  beforeEach(() => clearKeyCache());

  it('正しい JWT ならメールアドレス（小文字）を返す', async () => {
    const a = await createFakeAccess();
    const t = await a.sign(a.validClaims('Family-A@Example.com'));
    expect(await verifyAccessJwt(t, opts(a.fetcher))).toBe('family-a@example.com');
  });

  it('プレビュー用アプリの AUD も受け付ける', async () => {
    const a = await createFakeAccess();
    const t = await a.sign({ ...a.validClaims(), aud: AUD_PREVIEW });
    expect(await verifyAccessJwt(t, opts(a.fetcher))).toBe('family-a@example.com');
  });

  it('別の鍵で署名されたものは拒否', async () => {
    const real = await createFakeAccess();
    const fake = await createFakeAccess(); // 同じ kid・別の鍵
    const t = await fake.sign(real.validClaims());
    expect(await verifyAccessJwt(t, opts(real.fetcher))).toBeNull();
  });

  it('中身を書き換えたものは拒否', async () => {
    const a = await createFakeAccess();
    const t = await a.sign(a.validClaims());
    const [h, , s] = t.split('.');
    const forged = btoa(JSON.stringify({ ...a.validClaims('intruder@example.com') }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(await verifyAccessJwt(`${h}.${forged}.${s}`, opts(a.fetcher))).toBeNull();
  });

  it('期限切れ・AUD 違い・発行者違い・メールなしは拒否', async () => {
    const a = await createFakeAccess();
    const now = Math.floor(Date.now() / 1000);
    const cases = [
      { ...a.validClaims(), exp: now - 120 },
      { ...a.validClaims(), nbf: now + 600 },
      { ...a.validClaims(), aud: ['other-app'] },
      { ...a.validClaims(), iss: 'https://other-team.cloudflareaccess.com' },
      { ...a.validClaims(), email: undefined },
    ];
    for (const c of cases) expect(await verifyAccessJwt(await a.sign(c), opts(a.fetcher))).toBeNull();
  });

  it('RS256 以外・kid なし・形の崩れたトークンは拒否', async () => {
    const a = await createFakeAccess();
    expect(await verifyAccessJwt(await a.sign(a.validClaims(), { alg: 'none' }), opts(a.fetcher))).toBeNull();
    expect(await verifyAccessJwt(await a.sign(a.validClaims(), { kid: 'unknown' }), opts(a.fetcher))).toBeNull();
    expect(await verifyAccessJwt('abc', opts(a.fetcher))).toBeNull();
    expect(await verifyAccessJwt('a.b.c', opts(a.fetcher))).toBeNull();
  });

  it('公開鍵は取り置きして毎回は取りに行かない', async () => {
    const a = await createFakeAccess();
    const t = await a.sign(a.validClaims());
    await verifyAccessJwt(t, opts(a.fetcher));
    await verifyAccessJwt(t, opts(a.fetcher));
    expect(a.fetchCount()).toBe(1);
  });

  it('チームドメインの書き方の揺れをそろえる', () => {
    expect(normTeamDomain(' https://Family-Test.cloudflareaccess.com/ ')).toBe(TEAM);
  });
});

describe('authenticate', () => {
  beforeEach(() => clearKeyCache());
  const env = (over: Partial<Env> = {}): Env => ({
    DB: {} as D1Database,
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: `${AUD_PROD}, ${AUD_PREVIEW}`,
    ...over,
  });

  it('ヘッダーの JWT を検証して通す', async () => {
    const a = await createFakeAccess();
    const req = new Request('https://ikitai.pages.dev/api/places', {
      headers: { 'Cf-Access-Jwt-Assertion': await a.sign(a.validClaims()) },
    });
    expect(await authenticate(req, env(), a.fetcher)).toEqual({ email: 'family-a@example.com' });
  });

  it('Cookie（CF_Authorization）の JWT でも通す', async () => {
    const a = await createFakeAccess();
    const req = new Request('https://ikitai.pages.dev/api/places', {
      headers: { Cookie: `foo=1; CF_Authorization=${await a.sign(a.validClaims())}` },
    });
    expect(await authenticate(req, env(), a.fetcher)).toEqual({ email: 'family-a@example.com' });
  });

  it('認証情報がなければ 401', async () => {
    const a = await createFakeAccess();
    const res = await authenticate(new Request('https://ikitai.pages.dev/api/places'), env(), a.fetcher);
    expect(res instanceof Response && res.status).toBe(401);
  });

  it('メールアドレスのヘッダーだけでは通さない（JWT が必須）', async () => {
    const a = await createFakeAccess();
    const req = new Request('https://ikitai.pages.dev/api/places', {
      headers: { 'Cf-Access-Authenticated-User-Email': 'family-a@example.com' },
    });
    const res = await authenticate(req, env(), a.fetcher);
    expect(res instanceof Response && res.status).toBe(401);
  });

  it('Access の設定がない本番は誰も通さない（500）', async () => {
    const a = await createFakeAccess();
    const req = new Request('https://ikitai.pages.dev/api/places', {
      headers: { 'Cf-Access-Jwt-Assertion': await a.sign(a.validClaims()) },
    });
    const res = await authenticate(req, env({ ACCESS_AUD: '', DEV_AUTH_EMAIL: 'dev@example.com' }), a.fetcher);
    expect(res instanceof Response && res.status).toBe(500);
  });

  it('開発用のログイン省略は localhost で Access の設定がないときだけ', async () => {
    const local = new Request('http://localhost:8788/api/places');
    expect(await authenticate(local, env({ ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '', DEV_AUTH_EMAIL: 'Dev@Example.com' }))).toEqual({
      email: 'dev@example.com',
    });
    // Access の設定があれば、localhost でも JWT が必要
    const res = await authenticate(local, env({ DEV_AUTH_EMAIL: 'dev@example.com' }));
    expect(res instanceof Response && res.status).toBe(401);
  });
});
