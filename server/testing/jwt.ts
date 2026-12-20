import type { Jwk, KeyFetcher } from '../auth';

export const TEAM = 'family-test.cloudflareaccess.com';
export const AUD_PROD = 'aud-production-tag';
export const AUD_PREVIEW = 'aud-preview-tag';

const b64url = (bytes: Uint8Array | string) => {
  const b = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** テスト用の Access もどき: 鍵を作り、JWT に署名し、公開鍵を返す fetcher を用意する */
export async function createFakeAccess(kid = 'kid-1') {
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const pub = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as Jwk;
  const keys: Jwk[] = [{ ...pub, kid }];
  let fetchCount = 0;
  const fetcher: KeyFetcher = async (url) => {
    fetchCount++;
    if (url !== `https://${TEAM}/cdn-cgi/access/certs`) throw new Error(`unexpected url ${url}`);
    return keys;
  };

  async function sign(claims: Record<string, unknown>, header: Record<string, unknown> = {}) {
    const h = b64url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT', ...header }));
    const p = b64url(JSON.stringify(claims));
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${h}.${p}`)));
    return `${h}.${p}.${b64url(sig)}`;
  }

  const nowSec = () => Math.floor(Date.now() / 1000);
  const validClaims = (email = 'family-a@example.com') => ({
    aud: [AUD_PROD],
    email,
    iss: `https://${TEAM}`,
    iat: nowSec(),
    nbf: nowSec(),
    exp: nowSec() + 3600,
    type: 'app',
  });

  return { fetcher, sign, validClaims, fetchCount: () => fetchCount };
}
