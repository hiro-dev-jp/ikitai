import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearKeyCache } from './auth';
import { AI_MODELS, AI_TIMEOUT_MS, DAILY_EXTRACT_LIMIT, MAX_IMAGE_BYTES, MAX_TEXT_LENGTH } from './aiConfig';
import type { Env } from './env';
import { MAX_BODY_BYTES, jstDate } from './extract';
import type { Fetcher } from './fetchPage';
import { parseBridgeJson } from '../src/extract/bridge';
import { handleApi } from './router';
import { createTestD1 } from './testing/d1';
import { AUD_PROD, TEAM, createFakeAccess } from './testing/jwt';

const BASE = 'https://ikitai.pages.dev';
// テスト用の投稿文（架空の店名だけ）
const POST = '週末に「ひだまりベーカリー」へ。駅前の小さなパン屋さんで、駐車場あり。子連れでも入りやすい。';

type AiRun = (model: string, inputs: Record<string, unknown>) => Promise<unknown>;

/** choices 形式（OpenAI 互換）で JSON を返す AI のモック */
const replyWith = (value: unknown): AiRun => async () => ({ choices: [{ message: { role: 'assistant', content: JSON.stringify(value) } }] });

async function setup(run: AiRun | null = replyWith({ places: [] }), fetchUrl?: Fetcher) {
  clearKeyCache();
  const access = await createFakeAccess();
  const calls: { model: string; inputs: Record<string, unknown> }[] = [];
  const ai = run
    ? ({
        run: (model: string, inputs: Record<string, unknown>) => {
          calls.push({ model, inputs });
          return run(model, inputs);
        },
      } as unknown as Ai)
    : undefined;
  const env: Env = { DB: createTestD1(), AI: ai, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD_PROD };
  let clock = new Date('2026-12-20T09:00:00.000Z');
  const setClock = (iso: string) => (clock = new Date(iso));
  const tokens = {
    a: await access.sign(access.validClaims('family-a@example.com')),
    b: await access.sign(access.validClaims('family-b@example.com')),
  };
  async function call(body: unknown, who: keyof typeof tokens | null = 'a', method = 'POST') {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (who) headers['Cf-Access-Jwt-Assertion'] = tokens[who];
    const req = new Request(`${BASE}/api/extract`, {
      method,
      headers,
      body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const res = await handleApi(req, env, { now: () => clock, keyFetcher: access.fetcher, fetchUrl });
    return { status: res.status, body: (await res.json()) as unknown };
  }
  const usage = async (email = 'family-a@example.com') =>
    (await env.DB.prepare('SELECT date, count FROM extract_usage WHERE email = ?').bind(email).all()).results;
  return { call, setClock, calls, env, usage };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('/api/extract: 認証と入力', () => {
  it('ログインしていなければ 401 で、AI も呼ばない', async () => {
    const { call, calls } = await setup();
    const r = await call({ text: POST }, null);
    expect(r.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('POST 以外は 405', async () => {
    const { call } = await setup();
    expect((await call(undefined, 'a', 'GET')).status).toBe(405);
  });

  it('入力の形の誤りは 400（種類ごとにコードを分ける）', async () => {
    const { call, calls } = await setup();
    expect(await call('{壊れたJSON')).toMatchObject({ status: 400, body: { error: 'invalid_input' } });
    expect(await call({})).toMatchObject({ status: 400, body: { error: 'invalid_input' } });
    expect(await call({ text: POST, url: 'https://example.com' })).toMatchObject({ status: 400, body: { error: 'invalid_input' } });
    expect(await call({ text: 123 })).toMatchObject({ status: 400, body: { error: 'invalid_input' } });
    expect(await call({ text: '   ' })).toMatchObject({ status: 400, body: { error: 'text_empty' } });
    expect(await call({ text: 'あ'.repeat(MAX_TEXT_LENGTH + 1) })).toMatchObject({ status: 400, body: { error: 'text_too_long' } });
    expect(await call({ image: 'data:text/plain;base64,AAAA' })).toMatchObject({ status: 400, body: { error: 'invalid_image' } });
    expect(await call({ image: 'https://example.com/a.jpg' })).toMatchObject({ status: 400, body: { error: 'invalid_image' } });
    expect(await call({ image: 123 })).toMatchObject({ status: 400, body: { error: 'invalid_image' } });
    expect(calls).toHaveLength(0);
  });

  it('本文が大きすぎれば、読み切る前に 413 too_large（回数も数えない）', async () => {
    const { call, calls, usage } = await setup();
    expect(await call({ text: POST, junk: 'x'.repeat(MAX_BODY_BYTES) })).toMatchObject({ status: 413, body: { error: 'too_large' } });
    expect(calls).toHaveLength(0);
    expect(await usage()).toHaveLength(0);
  });

  it('上限ちょうど（8,000文字・すべて4バイト文字）でも本文の大きさの上限に収まる', async () => {
    const { call } = await setup();
    expect((await call({ text: '🍞'.repeat(MAX_TEXT_LENGTH / 2) })).status).toBe(200);
  });

  it('上限ちょうど（8,000文字）は受け付ける', async () => {
    const { call } = await setup();
    expect((await call({ text: 'あ'.repeat(MAX_TEXT_LENGTH) })).status).toBe(200);
  });

  it('AI のバインディングがなければ 500 not_configured（回数も数えない）', async () => {
    const { call, usage } = await setup(null);
    expect(await call({ text: POST })).toMatchObject({ status: 500, body: { error: 'not_configured' } });
    expect(await usage()).toHaveLength(0);
  });
});

describe('/api/extract: 抽出と整形', () => {
  it('決めたモデルに、JSON スキーマで出力を固定して頼む', async () => {
    const { call, calls } = await setup();
    await call({ text: POST });
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe(AI_MODELS.text);
    const fmt = calls[0].inputs.response_format as { type: string; json_schema: { schema: unknown } };
    expect(fmt.type).toBe('json_schema');
    expect(fmt.json_schema.schema).toBeTruthy();
    const messages = calls[0].inputs.messages as { role: string; content: string }[];
    expect(messages[1].content).toContain('ひだまりベーカリー');
  });

  it('AIブリッジ形式の配列で返し、カテゴリ・タグ・確からしさの不正値を直す', async () => {
    const { call } = await setup(
      replyWith({
        places: [
          {
            name: ' ひだまりベーカリー ',
            area: '駅前',
            category: 'パン屋', // 決まった値ではない → その他＋低
            tags: ['駐車場あり', 'Wi-Fiあり', '駐車場あり', '子連れOK'], // 候補にないものは外し、重複もまとめる → 低
            memo: '小さなパン屋',
            url: 'example.com/hidamari',
            confidence: { name: '高', area: 'たぶん', category: '高', tags: '高' }, // 不正値 → 低
          },
          { name: '', area: '', memo: '', url: '' }, // 何もない要素は捨てる
          'ただの文字列', // オブジェクトでない要素は捨てる
        ],
      }),
    );
    const r = await call({ text: POST });
    expect(r.status).toBe(200);
    expect(r.body).toEqual([
      {
        name: 'ひだまりベーカリー',
        area: '駅前',
        category: 'その他',
        tags: ['駐車場あり', '子連れOK'],
        memo: '小さなパン屋',
        url: 'https://example.com/hidamari',
        confidence: { name: '高', area: '低', category: '低', tags: '低' },
      },
    ]);
  });

  it('文字でない値・長すぎる値を直した項目は確からしさ「低」にして、確認フォームで要確認になる', async () => {
    const { call } = await setup(
      replyWith({
        places: [{ name: 'あ'.repeat(300), area: 123, category: 'カフェ', tags: [], memo: '', url: '', confidence: { name: '高', area: '高', category: '高', tags: '高' } }],
      }),
    );
    const r = await call({ text: POST });
    expect(r.body).toMatchObject([{ name: 'あ'.repeat(200), area: '', confidence: { name: '低', area: '低', category: '高' } }]);
    const parsed = parseBridgeJson(JSON.stringify(r.body));
    expect(parsed.ok && parsed.items[0].uncertain).toMatchObject({ name: true, area: true });
  });

  it('件数で切り捨てない（21件でも全部返す）', async () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ name: `ゆうやけ商店${i + 1}`, area: '', category: '買い物', tags: [], memo: '', url: '', confidence: {} }));
    const { call } = await setup(replyWith({ places: many }));
    expect((await call({ text: POST })).body).toHaveLength(21);
  });

  it('複数の場所は配列のまま返す', async () => {
    const place = (name: string) => ({ name, area: '北町', category: '公園', tags: ['屋外'], memo: '', url: '', confidence: { name: '高', area: '中', category: '高', tags: '中' } });
    const { call } = await setup(replyWith({ places: [place('みどりの森公園'), place('そよかぜ広場')] }));
    const r = await call({ text: POST });
    expect((r.body as { name: string }[]).map((p) => p.name)).toEqual(['みどりの森公園', 'そよかぜ広場']);
  });

  it('旧形式（response にオブジェクト）でも読める', async () => {
    const { call } = await setup(async () => ({ response: { places: [{ name: 'こもれび食堂', category: 'グルメ', tags: [], confidence: {} }] } }));
    const r = await call({ text: POST });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject([{ name: 'こもれび食堂', category: 'グルメ', confidence: { name: '低', area: '低' } }]);
  });

  it('場所が見つからなければ空配列', async () => {
    const { call } = await setup(replyWith({ places: [] }));
    expect(await call({ text: POST })).toEqual({ status: 200, body: [] });
  });

  it('JSON として読めない返事は 502 ai_bad_output', async () => {
    const { call } = await setup(async () => ({ choices: [{ message: { content: 'すみません、わかりません' } }] }));
    expect(await call({ text: POST })).toMatchObject({ status: 502, body: { error: 'ai_bad_output' } });
    const { call: call2 } = await setup(async () => ({ choices: [{ message: { content: '{"result": 1}' } }] }));
    expect(await call2({ text: POST })).toMatchObject({ status: 502, body: { error: 'ai_bad_output' } });
    // 空でない配列から1件も読めないときは「場所なし」ではなく失敗にする
    const { call: call3 } = await setup(replyWith({ places: [123, {}] }));
    expect(await call3({ text: POST })).toMatchObject({ status: 502, body: { error: 'ai_bad_output' } });
  });
});

describe('/api/extract: AI の失敗', () => {
  it('無料枠の使い切り（4006）は 503 ai_quota', async () => {
    const { call } = await setup(async () => {
      throw new Error('4006: you have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare\'s Workers Paid plan');
    });
    const r = await call({ text: POST });
    expect(r).toMatchObject({ status: 503, body: { error: 'ai_quota' } });
    expect((r.body as { message: string }).message).toContain('手入力');
  });

  it('そのほかのモデルのエラーは 502 ai_error', async () => {
    const { call } = await setup(async () => {
      throw new Error('3040: Capacity temporarily exceeded');
    });
    expect(await call({ text: POST })).toMatchObject({ status: 502, body: { error: 'ai_error' } });
  });

  it('時間がかかりすぎたら 504 ai_timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { call } = await setup(() => new Promise(() => {}));
    let done = false;
    const pending = call({ text: POST }).finally(() => (done = true));
    // 認証の確認（WebCrypto）が終わって AI を呼ぶまで待ってから、時計を進める
    for (let i = 0; i < 100 && !done; i++) {
      await new Promise((r) => setImmediate(r));
      await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS + 10);
    }
    expect(await pending).toMatchObject({ status: 504, body: { error: 'ai_timeout' } });
  });

  it('ログに入力本文も AI の返事も出さない', async () => {
    const logged: unknown[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => void logged.push(...args));
    }
    const secretReply = 'ひみつの返事ぱんだ';
    for (const run of [
      async () => {
        throw new Error(`model failed: ${POST}`);
      },
      async () => ({ choices: [{ message: { content: secretReply } }] }),
      replyWith({ places: [{ name: secretReply, category: 'カフェ', tags: [], confidence: {} }] }),
    ] as AiRun[]) {
      const { call } = await setup(run);
      await call({ text: POST });
    }
    // D1 の失敗（router の外側の catch を通らないこと）
    const broken = await setup();
    await broken.env.DB.prepare('DROP TABLE extract_usage').run();
    expect(await broken.call({ text: POST })).toMatchObject({ status: 500, body: { error: 'server_error' } });
    const all = logged.map((x) => (x instanceof Error ? `${x.message}\n${x.stack}` : typeof x === 'object' ? JSON.stringify(x) : String(x))).join('\n');
    expect(all).not.toContain('ひだまりベーカリー');
    expect(all).not.toContain(secretReply);
  });
});

describe('/api/extract: 1日の利用回数', () => {
  it(`1人1日${DAILY_EXTRACT_LIMIT}回まで。超えると 429 daily_limit で AI を呼ばない`, async () => {
    const { call, calls, usage, env } = await setup();
    for (let i = 0; i < DAILY_EXTRACT_LIMIT; i++) expect((await call({ text: POST })).status).toBe(200);
    const over = await call({ text: POST });
    expect(over).toMatchObject({ status: 429, body: { error: 'daily_limit' } });
    expect(calls).toHaveLength(DAILY_EXTRACT_LIMIT);
    // 記録は回数だけ（入力本文は残らない）
    expect(await usage()).toEqual([{ date: '2026-12-20', count: DAILY_EXTRACT_LIMIT }]);
    const cols = (await env.DB.prepare('PRAGMA table_info(extract_usage)').all<{ name: string }>()).results.map((c) => c.name);
    expect(cols).toEqual(['email', 'date', 'count']);
  });

  it('ほかの家族の回数とは別に数える', async () => {
    const { call } = await setup();
    for (let i = 0; i < DAILY_EXTRACT_LIMIT; i++) await call({ text: POST }, 'a');
    expect((await call({ text: POST }, 'a')).status).toBe(429);
    expect((await call({ text: POST }, 'b')).status).toBe(200);
  });

  it('日本時間の日付が変わると、また使える', async () => {
    const { call, setClock } = await setup();
    setClock('2026-12-20T14:59:00.000Z'); // 日本時間 12/20 23:59
    for (let i = 0; i < DAILY_EXTRACT_LIMIT; i++) await call({ text: POST });
    expect((await call({ text: POST })).status).toBe(429);
    setClock('2026-12-20T15:00:00.000Z'); // 日本時間 12/21 0:00
    expect((await call({ text: POST })).status).toBe(200);
  });

  it('AI が失敗しても回数に数える（AI を呼んだ分）', async () => {
    const { call, usage } = await setup(async () => {
      throw new Error('3040: Capacity temporarily exceeded');
    });
    await call({ text: POST });
    await call({ text: POST });
    expect(await usage()).toEqual([{ date: '2026-12-20', count: 2 }]);
  });

  it('残り1回のときに同時に押されても、AI を呼ぶのは1回だけ', async () => {
    const { call, calls, usage } = await setup();
    for (let i = 0; i < DAILY_EXTRACT_LIMIT - 1; i++) await call({ text: POST });
    const results = await Promise.all(Array.from({ length: 5 }, () => call({ text: POST })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 429)).toHaveLength(4);
    expect(calls).toHaveLength(DAILY_EXTRACT_LIMIT);
    expect(await usage()).toEqual([{ date: '2026-12-20', count: DAILY_EXTRACT_LIMIT }]);
  });

  it('入力の誤りは回数に数えない', async () => {
    const { call, usage } = await setup();
    await call({ text: '' });
    await call({ image: 'data:text/plain;base64,AAAA' });
    expect(await usage()).toHaveLength(0);
  });

  it('jstDate は日本時間の日付を返す', () => {
    expect(jstDate(new Date('2026-12-31T14:59:59.999Z'))).toBe('2026-12-31');
    expect(jstDate(new Date('2026-12-31T15:00:00.000Z'))).toBe('2027-01-01');
  });
});

describe('/api/extract: URL 入力', () => {
  const PAGE = '<html><head><title>そよかぜ広場</title><meta name="description" content="南町の広い芝生広場。入場無料で、ベビーカーでも散歩しやすい公園です。週末は家族連れでにぎわいます。"></head><body><p>駐車場あり</p></body></html>';
  /** example.com は公開アドレス、ページは PAGE を返す偽の通信 */
  const net: Fetcher = async (input) => {
    if (input.startsWith('https://cloudflare-dns.com')) return Response.json({ Status: 0, Answer: input.includes('type=AAAA') ? [] : [{ type: 1, data: '93.184.215.14' }] });
    if (input === 'https://example.com/soyokaze') return new Response(PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    throw new Error('接続できません');
  };
  const park = { name: 'そよかぜ広場', area: '南町', category: '公園', tags: ['無料', 'ベビーカー可'], memo: '', url: '', confidence: { name: '高', area: '高', category: '高', tags: '高' } };

  it('ページの内容を AI に渡して抽出し、1件で URL が空なら貼られた URL を入れる', async () => {
    const { call, calls, usage } = await setup(replyWith({ places: [park] }), net);
    const r = await call({ url: 'https://example.com/soyokaze' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject([{ name: 'そよかぜ広場', url: 'https://example.com/soyokaze' }]);
    const user = (calls[0].inputs.messages as { content: string }[])[1].content;
    expect(user).toContain('タイトル: そよかぜ広場');
    expect(user).toContain('南町の広い芝生広場');
    expect(await usage()).toEqual([{ date: '2026-12-20', count: 1 }]);
  });

  it('読めないページは 422 url_unreadable で本文を貼るよう案内し、AI を呼ばず回数にも数えない', async () => {
    const { call, calls, usage } = await setup(replyWith({ places: [park] }), net);
    const r = await call({ url: 'https://www.instagram.com/p/abc/' });
    expect(r).toMatchObject({ status: 422, body: { error: 'url_unreadable' } });
    expect((r.body as { message: string }).message).toContain('本文');
    expect(await call({ url: 'https://example.com/none' })).toMatchObject({ status: 422, body: { error: 'url_unreadable' } });
    expect(calls).toHaveLength(0);
    expect(await usage()).toHaveLength(0);
  });

  it('内部向けの URL は 400 url_not_allowed、形が違えば 400 invalid_url', async () => {
    const { call, calls } = await setup(replyWith({ places: [park] }), net);
    expect(await call({ url: 'http://169.254.169.254/latest/meta-data/' })).toMatchObject({ status: 400, body: { error: 'url_not_allowed' } });
    expect(await call({ url: 'ftp://example.com/' })).toMatchObject({ status: 400, body: { error: 'invalid_url' } });
    expect(await call({ url: '' })).toMatchObject({ status: 400, body: { error: 'invalid_url' } });
    expect(calls).toHaveLength(0);
  });
});

describe('/api/extract: 画像入力', () => {
  /** 先頭が JPEG（PNG・WebP）の印になっている、ちょうど n バイトの画像データ */
  const bytes = (n: number, type: 'jpeg' | 'png' | 'webp' = 'jpeg') => {
    const b = Buffer.alloc(n, 0x41);
    const head = type === 'jpeg' ? [0xff, 0xd8, 0xff, 0xe0] : type === 'png' ? [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] : [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')];
    Buffer.from(head).copy(b);
    return b;
  };
  const shot = (n = 3000, type: 'jpeg' | 'png' | 'webp' = 'jpeg') => `data:image/${type};base64,${bytes(n, type).toString('base64')}`;

  it('画像はビジョンモデルに、文字の指示と一緒に image_url で渡す', async () => {
    const { call, calls, usage } = await setup(replyWith({ places: [{ name: 'しずく水族館', area: '', category: '観光', tags: ['雨の日OK'], memo: '', url: '', confidence: { name: '高', area: '低', category: '中', tags: '中' } }] }));
    const img = shot();
    const r = await call({ image: img });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject([{ name: 'しずく水族館' }]);
    expect(calls[0].model).toBe(AI_MODELS.vision);
    const content = (calls[0].inputs.messages as { content: unknown }[])[1].content as { type: string; image_url?: { url: string } }[];
    expect(content.map((c) => c.type)).toEqual(['text', 'image_url']);
    expect(content[1].image_url?.url).toBe(img);
    expect(await usage()).toEqual([{ date: '2026-12-20', count: 1 }]);
  });

  it('PNG・WebP も受け付ける', async () => {
    const { call } = await setup();
    expect((await call({ image: shot(3000, 'png') })).status).toBe(200);
    expect((await call({ image: shot(3001, 'webp') })).status).toBe(200);
  });

  it(`ちょうど ${MAX_IMAGE_BYTES / 1024 / 1024}MB は受け付け、1バイトでも超えれば 413 image_too_large（AI を呼ばない）`, async () => {
    const { call, calls } = await setup();
    expect((await call({ image: shot(MAX_IMAGE_BYTES) })).status).toBe(200);
    expect((await call({ image: shot(MAX_IMAGE_BYTES - 1) })).status).toBe(200); // 末尾が = 1つ
    expect(await call({ image: shot(MAX_IMAGE_BYTES + 1) })).toMatchObject({ status: 413, body: { error: 'image_too_large' } });
    expect(calls).toHaveLength(2);
  });

  it('base64 として正しくない・中身が宣言と違う画像は 400 invalid_image（回数に数えない）', async () => {
    const { call, calls, usage } = await setup();
    for (const image of [
      'data:image/jpeg;base64,A==',
      'data:image/jpeg;base64,AAAAAAAAAAAAAAAAAAAAAAA', // 4 の倍数でない
      `data:image/jpeg;base64,${Buffer.alloc(300, 0x41).toString('base64')}`, // 画像の印がない
      `data:image/png;base64,${bytes(300).toString('base64')}`, // PNG と言って中身は JPEG
      'data:image/jpeg;base64,AA=A' + 'A'.repeat(40),
    ]) {
      expect(await call({ image })).toMatchObject({ status: 400, body: { error: 'invalid_image' } });
    }
    expect(calls).toHaveLength(0);
    expect(await usage()).toHaveLength(0);
  });

  it('ログに画像のデータを出さない（例外の文に画像が入っていても）', async () => {
    const logged: unknown[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logged.push(...a));
    const img = shot(600);
    const data = img.slice(img.indexOf(',') + 1, img.indexOf(',') + 60);
    const { call } = await setup(async (_m, inputs) => {
      throw new Error(`model failed: ${JSON.stringify(inputs)}`);
    });
    await call({ image: img });
    expect(logged.map((x) => (x instanceof Error ? `${x.message}${x.stack}` : String(x))).join('\n')).not.toContain(data);
  });
});
