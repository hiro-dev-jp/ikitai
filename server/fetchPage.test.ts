import { afterEach, describe, expect, it, vi } from 'vitest';
import { PAGE_LIMITS, checkUrl, fetchPage, isPrivateAddress, pageText, type Fetcher } from './fetchPage';

afterEach(() => vi.useRealTimers());

// 架空のお店のページ
const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>ひだまりベーカリー | 北町のパン屋</title>
<meta name="description" content="北町の小さなパン屋さん。焼きたてのクロワッサンが人気です。">
<meta property="og:title" content="ひだまりベーカリー">
<script>var secret = "スクリプトの中身";</script><style>.a{color:red}</style></head>
<body><nav>メニュー</nav><h1>ひだまりベーカリー</h1><p>駐車場あり &amp; 子連れ歓迎&#x3002;</p><footer>フッター</footer></body></html>`;

/** DNS（DoH）とページを返す偽の通信。hosts は名前→アドレス、pages は URL→応答 */
function fakeNet(hosts: Record<string, string[]>, pages: Record<string, () => Response>) {
  const calls: string[] = [];
  const fetcher: Fetcher = async (input) => {
    calls.push(input);
    const u = new URL(input);
    if (u.hostname === 'cloudflare-dns.com') {
      const name = u.searchParams.get('name') ?? '';
      const type = u.searchParams.get('type');
      if (!(name in hosts)) return Response.json({ Status: 3 }); // NXDOMAIN
      const addrs = hosts[name].filter((a) => (type === 'A' ? !a.includes(':') : a.includes(':')));
      return Response.json({ Status: 0, Answer: addrs.map((data) => ({ type: type === 'A' ? 1 : 28, data })) });
    }
    const page = pages[input];
    if (!page) throw new Error('接続できません');
    return page();
  };
  return { fetcher, calls, pageCalls: () => calls.filter((c) => !c.startsWith('https://cloudflare-dns.com')) };
}

const html = (body: string, headers: Record<string, string> = {}) => () => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } });
const redirect = (to: string) => () => new Response(null, { status: 302, headers: { Location: to } });

describe('行き先の確認（SSRF 対策）', () => {
  it.each([
    'ftp://example.com/',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'ただの文字',
  ])('http(s) 以外・形が違うものは invalid_url: %s', (u) => {
    expect(checkUrl(u)).toEqual({ ok: false, reason: 'invalid_url' });
  });

  it.each([
    'http://localhost/',
    'http://app.localhost/',
    'http://127.0.0.1/',
    'http://2130706433/', // 10進の 127.0.0.1（URL の解釈で 127.0.0.1 になる）
    'http://0x7f000001/',
    'http://10.0.0.5/',
    'http://172.16.0.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/', // クラウドのメタデータ
    'http://100.64.0.1/',
    'http://0.0.0.0/',
    'http://[::1]/',
    'http://[::]/',
    'http://[fd00::1]/',
    'http://[fe80::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:a9fe:a9fe]/',
    'http://intranet/',
    'http://printer.local/',
    'http://metadata.google.internal/',
    'http://user:pass@example.com/',
    'http://example.com:8080/',
  ])('内部向け・プライベートな行き先は url_not_allowed: %s', (u) => {
    expect(checkUrl(u)).toEqual({ ok: false, reason: 'url_not_allowed' });
  });

  it('公開のサイトは通す', () => {
    expect(checkUrl('https://example.com/hidamari').ok).toBe(true);
    expect(checkUrl('http://93.184.215.14/').ok).toBe(true);
    expect(checkUrl('https://example.com:443/').ok).toBe(true);
  });

  it('IP アドレスの判定', () => {
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    expect(isPrivateAddress('2606:4700:4700::1111')).toBe(false);
    expect(isPrivateAddress('10.1.2.3')).toBe(true);
    expect(isPrivateAddress('64:ff9b::7f00:1')).toBe(true);
    expect(isPrivateAddress('example.com')).toBeNull();
  });
});

describe('ページの取得', () => {
  it('タイトル（og: 優先）・説明文・本文を材料にする。スクリプトやナビは入れない', async () => {
    const net = fakeNet({ 'example.com': ['93.184.215.14'] }, { 'https://example.com/hidamari': html(HTML) });
    const r = await fetchPage('https://example.com/hidamari', net.fetcher);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.material).toContain('URL: https://example.com/hidamari');
    expect(r.material).toContain('タイトル: ひだまりベーカリー');
    expect(r.material).toContain('説明: 北町の小さなパン屋さん');
    expect(r.material).toContain('駐車場あり & 子連れ歓迎。');
    expect(r.material).not.toContain('スクリプトの中身');
    expect(r.material).not.toContain('メニュー');
    expect(r.material).not.toContain('color:red');
  });

  it('名前がプライベートなアドレスに向いていれば、ページを取りに行かない', async () => {
    const net = fakeNet({ 'evil.example': ['93.184.215.14', '10.0.0.1'] }, { 'https://evil.example/': html(HTML) });
    expect(await fetchPage('https://evil.example/', net.fetcher)).toEqual({ ok: false, reason: 'url_not_allowed' });
    expect(net.pageCalls()).toHaveLength(0);
  });

  it('名前が引けなければ（NXDOMAIN）取りに行かず、url_unreadable', async () => {
    const net = fakeNet({}, { 'https://nowhere.example/': html(HTML) });
    expect(await fetchPage('https://nowhere.example/', net.fetcher)).toEqual({ ok: false, reason: 'url_unreadable' });
    expect(net.pageCalls()).toHaveLength(0);
  });

  it('A は公開でも AAAA の問い合わせが失敗（SERVFAIL・壊れた応答・HTTP エラー）なら取りに行かない', async () => {
    for (const bad of [() => Response.json({ Status: 2 }), () => new Response('壊れた応答'), () => new Response('x', { status: 500 }), () => Response.json({ Status: 0, Answer: 'x' })]) {
      const pages: string[] = [];
      const fetcher: Fetcher = async (input) => {
        if (input.includes('type=AAAA')) return bad();
        if (input.includes('type=A')) return Response.json({ Status: 0, Answer: [{ type: 1, data: '93.184.215.14' }] });
        pages.push(input);
        return html(HTML)();
      };
      expect(await fetchPage('https://example.com/hidamari', fetcher)).toEqual({ ok: false, reason: 'url_unreadable' });
      expect(pages).toHaveLength(0);
    }
  });

  it('転送先がプライベートなら、そこへは行かない', async () => {
    const net = fakeNet({ 'example.com': ['93.184.215.14'] }, { 'https://example.com/go': redirect('http://169.254.169.254/latest/meta-data/') });
    expect(await fetchPage('https://example.com/go', net.fetcher)).toEqual({ ok: false, reason: 'url_not_allowed' });
    expect(net.pageCalls()).toEqual(['https://example.com/go']);
  });

  it('転送先の名前もプライベートか確かめ直す', async () => {
    const net = fakeNet(
      { 'example.com': ['93.184.215.14'], 'inner.example': ['192.168.0.10'] },
      { 'https://example.com/go': redirect('https://inner.example/'), 'https://inner.example/': html(HTML) },
    );
    expect(await fetchPage('https://example.com/go', net.fetcher)).toEqual({ ok: false, reason: 'url_not_allowed' });
    expect(net.pageCalls()).toEqual(['https://example.com/go']);
  });

  it(`転送は ${PAGE_LIMITS.redirects} 回まで`, async () => {
    const pages: Record<string, () => Response> = {};
    for (let i = 0; i < 10; i++) pages[`https://example.com/${i}`] = redirect(`/${i + 1}`);
    const net = fakeNet({ 'example.com': ['93.184.215.14'] }, pages);
    expect(await fetchPage('https://example.com/0', net.fetcher)).toEqual({ ok: false, reason: 'url_unreadable' });
    expect(net.pageCalls()).toHaveLength(PAGE_LIMITS.redirects + 1);
  });

  it('転送は上限内ならたどる。補完に使う URL は貼られた元の URL', async () => {
    const net = fakeNet({ 'example.com': ['93.184.215.14'] }, { 'https://example.com/a': redirect('/hidamari?tmp=1'), 'https://example.com/hidamari?tmp=1': html(HTML) });
    const r = await fetchPage('https://example.com/a', net.fetcher);
    expect(r.ok && r.url).toBe('https://example.com/a');
    expect(r.ok && r.material).toContain('タイトル: ひだまりベーカリー');
  });

  it('Shift_JIS のページ（meta の = の前後に空白あり）も文字化けせずに読む', async () => {
    // 「こもれび食堂」の Shift_JIS のバイト列を含むページ
    const sjis = (s: string) => new Uint8Array([...new TextEncoder().encode(s)]);
    const name = new Uint8Array([0x82, 0xb1, 0x82, 0xe0, 0x82, 0xea, 0x82, 0xd1, 0x90, 0x48, 0x93, 0xb0]);
    const filler = new Uint8Array(Array(60).fill(0x41));
    const parts = [sjis('<html><head><meta charset = "Shift_JIS"><title>'), name, sjis('</title></head><body><p>'), name, filler, sjis('</p></body></html>')];
    const body = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) (body.set(p, at), (at += p.length));
    const net = fakeNet({ 'example.com': ['93.184.215.14'] }, { 'https://example.com/sjis': () => new Response(body, { headers: { 'Content-Type': 'text/html' } }) });
    const r = await fetchPage('https://example.com/sjis', net.fetcher);
    expect(r.ok && r.material).toContain('タイトル: こもれび食堂');
  });

  it('大きなページは上限まで読んで打ち切る', async () => {
    let pulled = 0;
    const big = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(c) {
            pulled += 64 * 1024;
            c.enqueue(new TextEncoder().encode(`<p>${'ひだまりベーカリーの紹介文。'.repeat(1500)}</p>`.slice(0, 20000)));
            if (pulled > 20 * 1024 * 1024) c.close();
          },
        }),
        { headers: { 'Content-Type': 'text/html' } },
      );
    const net = fakeNet({ 'example.com': ['93.184.215.14'] }, { 'https://example.com/big': big });
    const r = await fetchPage('https://example.com/big', net.fetcher);
    expect(r.ok).toBe(true);
    expect(pulled).toBeLessThan(4 * 1024 * 1024);
    if (r.ok) expect(r.material.length).toBeLessThan(PAGE_LIMITS.bodyChars + 200);
  });

  it('HTML でない・エラー・中身がほとんどないページは url_unreadable', async () => {
    const net = fakeNet(
      { 'example.com': ['93.184.215.14'] },
      {
        'https://example.com/img': () => new Response('xx', { headers: { 'Content-Type': 'image/png' } }),
        'https://example.com/404': () => new Response('not found', { status: 404, headers: { 'Content-Type': 'text/html' } }),
        'https://example.com/empty': html('<html><head><title>ログイン</title></head><body><div id="app"></div></body></html>'),
      },
    );
    for (const p of ['img', '404', 'empty']) expect(await fetchPage(`https://example.com/${p}`, net.fetcher)).toEqual({ ok: false, reason: 'url_unreadable' });
  });

  it('ログインが要る SNS は取りに行かずに url_unreadable', async () => {
    const net = fakeNet({}, {});
    for (const u of ['https://www.instagram.com/p/abc/', 'https://x.com/someone/status/1', 'https://www.threads.net/@a/post/1']) {
      expect(await fetchPage(u, net.fetcher)).toEqual({ ok: false, reason: 'url_unreadable' });
    }
    expect(net.calls).toHaveLength(0);
  });

  it('時間がかかりすぎたら url_unreadable', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const fetcher: Fetcher = (input, init) =>
      input.startsWith('https://cloudflare-dns.com')
        ? Promise.resolve(Response.json({ Status: 0, Answer: input.endsWith('type=A') ? [{ type: 1, data: '93.184.215.14' }] : [] }))
        : new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    const pending = fetchPage('https://example.com/slow', fetcher);
    await vi.advanceTimersByTimeAsync(PAGE_LIMITS.timeoutMs + 10);
    expect(await pending).toEqual({ ok: false, reason: 'url_unreadable' });
  });
});

describe('HTML から文字を取り出す', () => {
  it('途中で切れて閉じていない script・head・コメントの中身は本文に入れない', () => {
    expect(pageText('<body><p>そよかぜ広場</p><script>var x = "ひみつのスクリプト"').body).toBe('そよかぜ広場');
    expect(pageText('<html><head><title>t</title><style>.a{color:red}').body).toBe('');
    expect(pageText('<p>本文</p><!-- 途中のコメント').body).toBe('本文');
    expect(pageText('<p>本文</p><div class="a').body).toBe('本文');
  });

  it('属性値の中に > があっても説明文が切れない', () => {
    const p = pageText('<meta name="description" content="北町 > 駅前のパン屋"><p>x</p>');
    expect(p.description).toBe('北町 > 駅前のパン屋');
  });

  it('og:description がなければ description を使い、文字参照を戻す', () => {
    const p = pageText(`<title>こもれび食堂 &amp; カフェ</title><meta content='駅前の食堂' name='description'><body><p>ランチ&nbsp;あり</p></body>`);
    expect(p).toEqual({ title: 'こもれび食堂 & カフェ', description: '駅前の食堂', body: 'ランチ あり' });
  });
});
