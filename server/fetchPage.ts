// かんたん登録の URL 入力: サーバーがページを取りに行き、抽出の材料（タイトル・説明文・本文）にする。
// 家族が貼った URL でサーバーに内部向けの通信をさせない（SSRF）ため、行き先・転送・大きさ・時間を絞る。
// 取得したページの中身はログにも DB にも残さない。

/** ページ取得の上限 */
export const PAGE_LIMITS = {
  /** 転送（リダイレクト）をたどる回数 */
  redirects: 3,
  /** 全体の待ち時間（ミリ秒）。名前解決・転送を含む */
  timeoutMs: 8000,
  /** 読み込む大きさ（バイト）。超えた分は読まずに打ち切る（タイトル・説明文は先頭にあるので足りる） */
  bytes: 1024 * 1024,
  /** AI に渡す本文の文字数（消費と応答時間を抑えるため、貼り付けの上限より小さく） */
  bodyChars: 4000,
  /** 説明文と本文を合わせてこれより短ければ「読めなかった」とみなす */
  minChars: 40,
  urlLength: 2048,
} as const;

/**
 * ログインしないと中身が見られない SNS。取りに行ってもログイン画面しか返らないので、すぐに「本文を貼って」と案内する
 */
const LOGIN_WALLED = ['instagram.com', 'threads.net', 'threads.com', 'facebook.com', 'fb.com', 'x.com', 'twitter.com', 'tiktok.com'];

export type PageFailure =
  /** URL の形が正しくない・http(s) でない */
  | 'invalid_url'
  /** 内部向け・プライベートな行き先 */
  | 'url_not_allowed'
  /** 取得できない・中身がない（SNS のログイン画面、エラー、HTML でない、時間切れなど） */
  | 'url_unreadable';

export type PageResult = { ok: true; material: string; url: string } | { ok: false; reason: PageFailure };

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

// ---- 行き先の確認 ----

function parseIPv4(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

/** 公開されていない IPv4（ループバック・プライベート・リンクローカル・CGNAT・予約など） */
export function isPrivateIPv4(p: number[]): boolean {
  const [a, b, c] = p;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

/** IPv6 を 8 つの 16 ビットに展開する（:: の省略と、末尾の IPv4 表記に対応） */
function parseIPv6(host: string): number[] | null {
  let h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!h.includes(':')) return null;
  h = h.split('%')[0];
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(h);
  if (v4) {
    const p = parseIPv4(v4[1]);
    if (!p) return null;
    h = h.slice(0, -v4[1].length) + `${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  const [head, tail, ...rest] = h.split('::');
  if (rest.length) return null;
  const hs = head ? head.split(':') : [];
  const ts = tail !== undefined && tail !== '' ? tail.split(':') : [];
  const fill = tail === undefined ? 0 : 8 - hs.length - ts.length;
  if (fill < 0 || (tail === undefined && hs.length !== 8)) return null;
  const all = [...hs, ...Array(fill).fill('0'), ...ts];
  if (all.length !== 8 || !all.every((x) => /^[0-9a-f]{1,4}$/.test(x))) return null;
  return all.map((x) => parseInt(x, 16));
}

/** 公開されていない IPv6（未指定・ループバック・ユニークローカル・リンクローカル・IPv4 対応アドレス経由のプライベートなど） */
export function isPrivateIPv6(w: number[]): boolean {
  const zeroHead = w.slice(0, 5).every((x) => x === 0);
  if (zeroHead && w[5] === 0 && w[6] === 0 && (w[7] === 0 || w[7] === 1)) return true; // :: と ::1
  // ::ffff:a.b.c.d（IPv4 射影）と ::a.b.c.d（IPv4 互換）は中の IPv4 で判断
  if (zeroHead && (w[5] === 0xffff || w[5] === 0)) {
    return isPrivateIPv4([w[6] >> 8, w[6] & 255, w[7] >> 8, w[7] & 255]);
  }
  if (w[0] === 0x64 && w[1] === 0xff9b) return isPrivateIPv4([w[6] >> 8, w[6] & 255, w[7] >> 8, w[7] & 255]); // NAT64
  if ((w[0] & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((w[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
  if ((w[0] & 0xff00) === 0xff00) return true; // マルチキャスト
  if (w[0] === 0x2001 && w[1] === 0x0db8) return true; // 文書用
  return false;
}

/** IP アドレスの文字列が公開されていない行き先か。IP でなければ null */
export function isPrivateAddress(addr: string): boolean | null {
  const v4 = parseIPv4(addr);
  if (v4) return isPrivateIPv4(v4);
  const v6 = parseIPv6(addr);
  if (v6) return isPrivateIPv6(v6);
  return null;
}

const hostIs = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** URL の形と行き先（名前解決の前に分かる分）を確かめる */
export function checkUrl(raw: string): { ok: true; url: URL } | { ok: false; reason: PageFailure } {
  if (raw.length > PAGE_LIMITS.urlLength) return { ok: false, reason: 'invalid_url' };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'invalid_url' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'invalid_url' };
  if (url.username || url.password) return { ok: false, reason: 'url_not_allowed' };
  if (url.port && url.port !== '80' && url.port !== '443') return { ok: false, reason: 'url_not_allowed' };
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return { ok: false, reason: 'invalid_url' };
  const ip = isPrivateAddress(host);
  if (ip === true) return { ok: false, reason: 'url_not_allowed' };
  if (ip === null) {
    // 名前: 1語だけ（社内向けの短い名前）や内部向けのドメインは受け付けない
    if (!host.includes('.')) return { ok: false, reason: 'url_not_allowed' };
    if (['localhost', 'local', 'internal', 'home.arpa', 'lan', 'intranet', 'corp'].some((d) => hostIs(host, d))) return { ok: false, reason: 'url_not_allowed' };
    // 数字だけの名前（10進・16進の IP 表記のごまかし）
    if (/^[0-9.]+$/.test(host) || /^0x/i.test(host)) return { ok: false, reason: 'url_not_allowed' };
  }
  return { ok: true, url };
}

/**
 * 名前を DNS over HTTPS で引き、プライベートなアドレスに向いていないか確かめる（取りに行く前の確認）。
 * A・AAAA の両方を確かめ、どちらかが引けなかった（DNS のエラー・応答の形が違う）ら 'fail'、
 * 1つでもプライベートなら 'private'、公開のアドレスだけなら 'public'。
 * 実際の接続先は DNS をもう一度引くので、リバインディングを完全には防げない。
 * 接続時の遮断は Workers の仕組み（プライベート IP へ出られない・global_fetch_strictly_public）に任せる
 */
export async function resolveHost(host: string, fetcher: Fetcher, signal: AbortSignal): Promise<'public' | 'private' | 'fail'> {
  const ip = isPrivateAddress(host);
  if (ip !== null) return ip ? 'private' : 'public'; // IP をそのまま書いた URL
  const answers: string[] = [];
  for (const type of ['A', 'AAAA'] as const) {
    const res = await fetcher(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, {
      headers: { Accept: 'application/dns-json' },
      signal,
    });
    if (!res.ok) return 'fail';
    const data = (await res.json().catch(() => null)) as { Status?: unknown; Answer?: unknown } | null;
    // Status 0 = NOERROR。NXDOMAIN（3）・SERVFAIL（2）などは引けなかったものとする
    if (!data || data.Status !== 0) return 'fail';
    if (data.Answer !== undefined && !Array.isArray(data.Answer)) return 'fail';
    for (const a of (data.Answer ?? []) as { type?: unknown; data?: unknown }[]) {
      if ((a.type === 1 || a.type === 28) && typeof a.data === 'string') answers.push(a.data);
    }
  }
  if (answers.length === 0) return 'fail';
  return answers.every((x) => isPrivateAddress(x) === false) ? 'public' : 'private';
}

// ---- 取得 ----

class Abort extends Error {}

/** 本文を上限まで読む（超えた分は読まない） */
async function readLimited(res: Response, maxBytes: number): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    const take = value.subarray(0, maxBytes - size);
    chunks.push(take);
    size += take.byteLength;
  }
  await reader.cancel().catch(() => {});
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return all;
}

function decode(bytes: Uint8Array, contentType: string): string {
  const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 4096));
  // HTTP ヘッダーの指定を優先し、なければ HTML の meta（charset="…" と http-equiv の content="…; charset=…" の両方。= の前後の空白も許す）
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta\b[^>]*?charset\s*=\s*["']?\s*([\w-]+)/i.exec(head)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset.toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/**
 * URL のページを取り、抽出の材料を作る。
 * 転送は自分でたどり、たどるたびに行き先を確かめ直す。全体で時間を区切る
 */
export async function fetchPage(raw: string, fetcher: Fetcher): Promise<PageResult> {
  const first = checkUrl(raw.trim());
  if (!first.ok) return first;
  if (LOGIN_WALLED.some((d) => hostIs(first.url.hostname.toLowerCase(), d))) return { ok: false, reason: 'url_unreadable' };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Abort()), PAGE_LIMITS.timeoutMs);
  try {
    let url = first.url;
    for (let hop = 0; ; hop++) {
      const dns = await resolveHost(url.hostname.replace(/^\[|\]$/g, ''), fetcher, ctrl.signal);
      if (dns === 'private') return { ok: false, reason: 'url_not_allowed' };
      if (dns === 'fail') return { ok: false, reason: 'url_unreadable' };
      const res = await fetcher(url.href, {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: { Accept: 'text/html,application/xhtml+xml;q=0.9,text/plain;q=0.8', 'Accept-Language': 'ja,en;q=0.5', 'User-Agent': 'Mozilla/5.0 (compatible; ikitai-reader/1.0)' },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('Location');
        await res.body?.cancel().catch(() => {});
        if (!loc || hop >= PAGE_LIMITS.redirects) return { ok: false, reason: 'url_unreadable' };
        const next = checkUrl(new URL(loc, url).href);
        if (!next.ok) return { ok: false, reason: next.reason === 'invalid_url' ? 'url_unreadable' : next.reason };
        if (LOGIN_WALLED.some((d) => hostIs(next.url.hostname.toLowerCase(), d))) return { ok: false, reason: 'url_unreadable' };
        url = next.url;
        continue;
      }
      const type = (res.headers.get('Content-Type') ?? '').toLowerCase();
      if (!res.ok || !/text\/html|application\/xhtml\+xml|text\/plain/.test(type)) {
        await res.body?.cancel().catch(() => {});
        return { ok: false, reason: 'url_unreadable' };
      }
      const page = pageText(decode(await readLimited(res, PAGE_LIMITS.bytes), type), type.includes('text/plain'));
      if ((page.description + page.body).replace(/\s/g, '').length < PAGE_LIMITS.minChars) return { ok: false, reason: 'url_unreadable' };
      // 補完に使う URL は、転送後ではなく貼られた元の URL（短縮 URL や一時的な引数を避ける）
      return { ok: true, url: first.url.href, material: toMaterial(url.href, page) };
    }
  } catch {
    // 時間切れ・接続できない・名前が引けないなど。理由はログに出さない（ページの中身を残さないため、詳しく調べない）
    return { ok: false, reason: 'url_unreadable' };
  } finally {
    clearTimeout(timer);
  }
}

// ---- HTML から文字を取り出す ----

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const clean = (s: string) => decodeEntities(s).replace(/\s+/g, ' ').trim();

export interface PageText {
  title: string;
  description: string;
  body: string;
}

/** HTML からタイトル・説明文（og: を優先）・本文の文字を取り出す */
export function pageText(html: string, plain = false): PageText {
  if (plain) return { title: '', description: '', body: html.replace(/\s+/g, ' ').trim().slice(0, PAGE_LIMITS.bodyChars) };
  const metas = new Map<string, string>();
  // 属性値の中の > で切れないよう、引用符の中はまとめて読む
  for (const tag of html.match(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? []) {
    const attr = (name: string) => new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
    const key = attr('property') ?? attr('name');
    const content = attr('content');
    if (key && content) {
      const k = (key[2] ?? key[3] ?? key[4] ?? '').toLowerCase();
      if (!metas.has(k)) metas.set(k, clean(content[2] ?? content[3] ?? content[4] ?? ''));
    }
  }
  const title = metas.get('og:title') || clean(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '');
  const description = metas.get('og:description') || metas.get('description') || '';
  const body = decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<head\b[\s\S]*?<\/head>/gi, ' ')
      .replace(/<title\b[\s\S]*?<\/title>/gi, ' ')
      .replace(/<(script|style|noscript|svg|template|iframe|nav|footer|form)\b[\s\S]*?<\/\1>/gi, ' ')
      // 読み込みを途中で打ち切って閉じていない head・script などは、そこから後ろを捨てる
      .replace(/<(head|script|style|noscript|svg|template|iframe)\b[\s\S]*$/i, ' ')
      .replace(/<!--[\s\S]*$/, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/gi, '\n')
      .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, ' ')
      .replace(/<[^>]*$/, ' '),
  )
    .replace(/[ \t\u3000]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
    .slice(0, PAGE_LIMITS.bodyChars);
  return { title: title.slice(0, 300), description: description.slice(0, 1000), body };
}

function toMaterial(url: string, p: PageText): string {
  return [`URL: ${url}`, p.title && `タイトル: ${p.title}`, p.description && `説明: ${p.description}`, p.body && `本文:\n${p.body}`].filter(Boolean).join('\n');
}
