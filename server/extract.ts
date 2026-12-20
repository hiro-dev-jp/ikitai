import { extractJson, sanitizeExtracted } from '../src/extract/bridge';
import { AI_MAX_OUTPUT_TOKENS, AI_MODELS, AI_TEXT_EXTRA, AI_TIMEOUT_MS, DAILY_EXTRACT_LIMIT, EXTRACT_SCHEMA, EXTRACT_SYSTEM_PROMPT, MAX_IMAGE_BYTES, MAX_TEXT_LENGTH } from './aiConfig';
import type { Env } from './env';
import { error, json } from './http';
import { fetchPage, type Fetcher } from './fetchPage';

// かんたん登録の抽出 API。
// 入力本文・画像・抽出結果は、ログにも D1 にも残さない（D1 に残すのは 1日の利用回数だけ）。
// そのため、ここでは console に入力や AI の返事を出さない。失敗の種類（コード）だけを出す。

/** 日本時間の日付（YYYY-MM-DD）。家族の「1日」は日本時間で数える */
export function jstDate(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

type Input = { kind: 'text'; text: string } | { kind: 'url'; url: string } | { kind: 'image'; dataUrl: string };

const IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]*={0,2})$/;
/** base64 の長さから元のバイト数を出す */
export const base64Bytes = (b64: string) => (b64.length / 4) * 3 - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);

/** 画像の data URL を確かめる。base64 として正しい形で、中身の先頭が宣言どおりの画像形式であること */
export function checkImage(dataUrl: unknown): 'ok' | 'invalid' | 'too_large' {
  const m = typeof dataUrl === 'string' ? IMAGE_RE.exec(dataUrl) : null;
  if (!m) return 'invalid';
  const [, type, b64] = m;
  if (b64.length < 16 || b64.length % 4 !== 0) return 'invalid';
  if (base64Bytes(b64) > MAX_IMAGE_BYTES) return 'too_large';
  let head: number[];
  try {
    head = [...atob(b64.slice(0, 16))].map((c) => c.charCodeAt(0));
  } catch {
    return 'invalid';
  }
  const ascii = (from: number, to: number) => String.fromCharCode(...head.slice(from, to));
  const ok =
    (type === 'jpeg' && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) ||
    (type === 'png' && head[0] === 0x89 && ascii(1, 4) === 'PNG') ||
    (type === 'webp' && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP');
  return ok ? 'ok' : 'invalid';
}

function readInput(body: unknown): Input | Response {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return error(400, 'invalid_input', '送られた内容の形式が違います。');
  }
  const b = body as Record<string, unknown>;
  const given = (['text', 'url', 'image'] as const).filter((k) => b[k] !== undefined);
  if (given.length !== 1) return error(400, 'invalid_input', '文章・URL・画像のどれか1つを送ってください。');
  if (given[0] === 'url') {
    if (typeof b.url !== 'string' || !b.url.trim()) return error(400, 'invalid_url', 'URLの形が正しくありません。');
    return { kind: 'url', url: b.url.trim() };
  }
  if (given[0] === 'image') {
    const check = checkImage(b.image);
    if (check === 'invalid') return error(400, 'invalid_image', '画像の形式が違います。JPEG・PNG・WebP の画像を選んでください。');
    if (check === 'too_large') return error(413, 'image_too_large', '画像が大きすぎます。2MB 以下にしてください。');
    return { kind: 'image', dataUrl: b.image as string };
  }
  if (typeof b.text !== 'string') return error(400, 'invalid_input', '文章は文字で送ってください。');
  const text = b.text.trim();
  if (!text) return error(400, 'text_empty', '読み取る文章が空です。');
  if (text.length > MAX_TEXT_LENGTH) {
    return error(400, 'text_too_long', `文章が長すぎます。${MAX_TEXT_LENGTH.toLocaleString()}文字以内にしてください。`);
  }
  return { kind: 'text', text };
}

/**
 * 今日の利用回数を1つ増やす。上限に達していれば増やさずに false。
 * 「数えて足す」を1文で行うので、同時に押されても上限を超えない。
 */
async function takeQuota(db: D1Database, email: string, date: string): Promise<boolean> {
  const row = await db
    .prepare(
      `INSERT INTO extract_usage (email, date, count) VALUES (?1, ?2, 1)
       ON CONFLICT (email, date) DO UPDATE SET count = count + 1 WHERE count < ?3
       RETURNING count`,
    )
    .bind(email, date, DAILY_EXTRACT_LIMIT)
    .first<{ count: number }>();
  return row !== null;
}

class Timeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Timeout()), ms);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

/** AI の失敗の種類。無料枠の使い切り（Workers AI のエラー 4006）は別にして、手入力への案内を変える */
export function classifyAiError(e: unknown): 'ai_timeout' | 'ai_quota' | 'ai_error' {
  if (e instanceof Timeout) return 'ai_timeout';
  const msg = e instanceof Error ? e.message : String(e);
  if (/\b4006\b|daily free allocation|neurons/i.test(msg)) return 'ai_quota';
  return 'ai_error';
}

/** モデルの返事から本文を取り出す（OpenAI 形式の choices と、旧形式の response の両方に対応） */
export function modelOutput(res: unknown): unknown {
  if (typeof res !== 'object' || res === null) return undefined;
  const r = res as Record<string, unknown>;
  const choices = r.choices;
  if (Array.isArray(choices)) {
    const content = (choices[0] as { message?: { content?: unknown } } | undefined)?.message?.content;
    if (typeof content === 'string') return content;
  }
  return r.response;
}

const MESSAGES = {
  ai_timeout: 'AIの読み取りに時間がかかりすぎました。少し待ってもう一度試すか、手入力に切り替えてください。',
  ai_quota: '今日のAIの無料枠を使い切りました。次の日本時間の朝9時に無料枠が戻ります。それまでは手入力で登録してください。',
  ai_error: 'AIで読み取れませんでした。少し待ってもう一度試すか、手入力に切り替えてください。',
  ai_bad_output: 'AIの返事をうまく読み取れませんでした。もう一度試すか、手入力に切り替えてください。',
} as const;

/** ページが読めなかったときの案内（エラーではなく、本文を貼る方法へ誘導する） */
const URL_UNREADABLE =
  'このページは読み取れませんでした（Instagram などログインが必要なサイトや、外から読めないサイトがあります）。投稿やページの本文をコピーして、URL の代わりに貼ってください。';

const STATUS = { ai_timeout: 504, ai_quota: 503, ai_error: 502, ai_bad_output: 502 } as const;

/** 受け付ける本文の上限（バイト）。画像 2MB を base64 にした大きさ（約 2.7MB）に JSON の分を足した大きさ。文章・URL はこの中で別に上限を確かめる */
export const MAX_BODY_BYTES = 3 * 1024 * 1024;

class TooLarge extends Error {}

/** 本文を上限まで読む。上限を超えたらその時点で読むのをやめる（Content-Length がなくても止まる） */
async function readBodyLimited(request: Request, maxBytes: number): Promise<string> {
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new TooLarge();
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new TooLarge();
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

export async function handleExtract(env: Env, request: Request, email: string, now: Date, fetcher: Fetcher = (u, i) => fetch(u, i)): Promise<Response> {
  // ここで起きた失敗は外へ投げず、コードだけをログに出す（router の外側の catch は例外の中身を出すため）
  try {
    return await extract(env, request, email, now, fetcher);
  } catch (e) {
    console.error('extract failed', 'server_error', e instanceof Error ? e.name : typeof e);
    return error(500, 'server_error', 'サーバーで問題が起きました。時間をおいてもう一度試すか、手入力に切り替えてください。');
  }
}

async function extract(env: Env, request: Request, email: string, now: Date, fetcher: Fetcher): Promise<Response> {
  let body: unknown;
  try {
    body = JSON.parse(await readBodyLimited(request, MAX_BODY_BYTES));
  } catch (e) {
    if (e instanceof TooLarge) return error(413, 'too_large', '送られた内容が大きすぎます。文章は8,000文字以内、画像は2MB以下にしてください。');
    return error(400, 'invalid_input', '送られた内容の形式が違います。');
  }
  const input = readInput(body);
  if (input instanceof Response) return input;

  if (!env.AI) return error(500, 'not_configured', 'AIの読み取りが設定されていません。手入力で登録してください。');

  // URL のときは、先にページを取って材料にする（取れなければ AI を呼ばないので、回数にも数えない）
  let material: string | { type: string; text?: string; image_url?: { url: string } }[];
  let model: string = AI_MODELS.text;
  let pageUrl = '';
  if (input.kind === 'url') {
    const page = await fetchPage(input.url, fetcher);
    if (!page.ok) {
      if (page.reason === 'invalid_url') return error(400, 'invalid_url', 'URLの形が正しくありません。http:// か https:// で始まるURLを貼ってください。');
      if (page.reason === 'url_not_allowed') return error(400, 'url_not_allowed', 'このURLは読み取れません。投稿やページの本文をコピーして貼ってください。');
      return error(422, 'url_unreadable', URL_UNREADABLE);
    }
    material = `次のウェブページの内容から抽出してください。\n\n${page.material}`;
    pageUrl = page.url;
  } else if (input.kind === 'image') {
    material = [
      { type: 'text', text: '次の画像（SNS の投稿やお店のページのスクリーンショット）に写っている文字から抽出してください。' },
      { type: 'image_url', image_url: { url: input.dataUrl } },
    ];
    model = AI_MODELS.vision;
  } else {
    material = `次の投稿文から抽出してください。\n\n${input.text}`;
  }

  if (!(await takeQuota(env.DB, email, jstDate(now)))) {
    return error(429, 'daily_limit', `かんたん登録は1日${DAILY_EXTRACT_LIMIT}回までです。明日また使えます。今日は手入力で登録してください。`);
  }

  let res: unknown;
  try {
    res = await withTimeout(
      env.AI.run(model as Parameters<Ai['run']>[0], {
        messages: [
          { role: 'system', content: EXTRACT_SYSTEM_PROMPT },
          { role: 'user', content: material },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'places', schema: EXTRACT_SCHEMA, strict: true } },
        max_completion_tokens: AI_MAX_OUTPUT_TOKENS,
        temperature: 0,
        ...AI_TEXT_EXTRA,
      } as never),
      AI_TIMEOUT_MS,
    );
  } catch (e) {
    const code = classifyAiError(e);
    console.error('extract failed', code);
    return error(STATUS[code], code, MESSAGES[code]);
  }

  const out = modelOutput(res);
  const value = typeof out === 'string' ? (extractJson(out) as { ok: boolean; value?: unknown }) : { ok: out !== undefined, value: out };
  const places = value.ok ? sanitizeExtracted(value.value) : null;
  if (!places) {
    console.error('extract failed', 'ai_bad_output');
    return error(STATUS.ai_bad_output, 'ai_bad_output', MESSAGES.ai_bad_output);
  }
  // URL から読んだ1件で URL が空なら、貼られたページの URL を入れる（確認フォームで直せる）
  if (pageUrl && places.length === 1 && !places[0].url) places[0].url = pageUrl;
  return json(places);
}
