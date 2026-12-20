import type { Env } from './env';
import { error } from './http';

/** Access の公開鍵（JWK）。kid で選ぶ */
export type Jwk = JsonWebKey & { kid?: string };
export type KeyFetcher = (certsUrl: string) => Promise<Jwk[]>;

export const fetchAccessKeys: KeyFetcher = async (certsUrl) => {
  const res = await fetch(certsUrl);
  if (!res.ok) throw new Error(`certs ${res.status}`);
  const body = (await res.json()) as { keys?: unknown };
  return Array.isArray(body.keys) ? (body.keys as Jwk[]) : [];
};

const KEY_TTL_MS = 60 * 60 * 1000;
const REFETCH_MIN_MS = 30 * 1000;
const keyCache = new Map<string, { keys: Jwk[]; at: number }>();

export function clearKeyCache(): void {
  keyCache.clear();
}

async function findKey(certsUrl: string, kid: string, fetcher: KeyFetcher, nowMs: number): Promise<Jwk | undefined> {
  let cached = keyCache.get(certsUrl);
  const stale = !cached || nowMs - cached.at > KEY_TTL_MS;
  // 鍵の入れ替え直後に知らない kid が来たら取り直す（連続取得はしない）
  const unknownKid = cached && !cached.keys.some((k) => k.kid === kid) && nowMs - cached.at > REFETCH_MIN_MS;
  if (stale || unknownKid) {
    cached = { keys: await fetcher(certsUrl), at: nowMs };
    keyCache.set(certsUrl, cached);
  }
  return cached?.keys.find((k) => k.kid === kid);
}

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function decodePart(s: string): Record<string, unknown> {
  const v: unknown = JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('bad part');
  return v as Record<string, unknown>;
}

/** 'https://x.cloudflareaccess.com/' のような書き方も x.cloudflareaccess.com にそろえる */
export function normTeamDomain(v: string): string {
  return v.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
}

export interface VerifyOptions {
  teamDomain: string;
  audiences: string[];
  fetcher?: KeyFetcher;
  now?: Date;
}

const CLOCK_LEEWAY_SEC = 30;

/**
 * Access の JWT（Cf-Access-Jwt-Assertion）を検証し、ログインした人のメールアドレスを返す。
 * 署名（RS256・Access の公開鍵）、発行者、AUD、有効期限のどれかが合わなければ null。
 */
export async function verifyAccessJwt(token: string, opts: VerifyOptions): Promise<string | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [h, p, s] = parts;
    const header = decodePart(h);
    const payload = decodePart(p);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

    const team = normTeamDomain(opts.teamDomain);
    const nowMs = (opts.now ?? new Date()).getTime();
    const jwk = await findKey(`https://${team}/cdn-cgi/access/certs`, header.kid, opts.fetcher ?? fetchAccessKeys, nowMs);
    if (!jwk || jwk.kty !== 'RSA' || !jwk.n || !jwk.e) return null;

    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
    if (!ok) return null;

    const nowSec = Math.floor(nowMs / 1000);
    if (typeof payload.exp !== 'number' || payload.exp + CLOCK_LEEWAY_SEC <= nowSec) return null;
    if (typeof payload.nbf === 'number' && payload.nbf - CLOCK_LEEWAY_SEC > nowSec) return null;
    if (payload.iss !== `https://${team}`) return null;
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!aud.some((a) => typeof a === 'string' && opts.audiences.includes(a))) return null;
    if (typeof payload.email !== 'string' || !payload.email.includes('@')) return null;
    return payload.email.trim().toLowerCase();
  } catch {
    return null;
  }
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

const isLocalHost = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

/**
 * リクエストの送り主を確かめる。成功ならメールアドレス、失敗なら返すべき Response。
 * Access の設定がない本番環境では、誰も通さない（500）。
 */
export async function authenticate(request: Request, env: Env, fetcher?: KeyFetcher): Promise<{ email: string } | Response> {
  const team = env.ACCESS_TEAM_DOMAIN ? normTeamDomain(env.ACCESS_TEAM_DOMAIN) : '';
  const audiences = (env.ACCESS_AUD ?? '').split(',').map((a) => a.trim()).filter(Boolean);

  if (!team || audiences.length === 0) {
    const host = new URL(request.url).hostname;
    if (env.DEV_AUTH_EMAIL && isLocalHost(host)) return { email: env.DEV_AUTH_EMAIL.trim().toLowerCase() };
    return error(500, 'not_configured', 'サーバーのログイン設定がまだです。管理者に連絡してください。');
  }

  const token = request.headers.get('Cf-Access-Jwt-Assertion') ?? readCookie(request.headers.get('Cookie'), 'CF_Authorization');
  if (!token) return error(401, 'unauthorized', 'ログインが必要です。');
  const email = await verifyAccessJwt(token, { teamDomain: team, audiences, fetcher });
  if (!email) return error(401, 'unauthorized', 'ログインの有効期限が切れたか、確認できませんでした。もう一度ログインしてください。');
  return { email };
}
