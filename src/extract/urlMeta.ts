export interface PageMeta {
  title: string;
  description: string;
}

/** HTML からタイトルと説明文を取り出す（og: を優先） */
export function parseMeta(html: string): PageMeta {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const meta = (sel: string) => doc.querySelector<HTMLMetaElement>(sel)?.content?.trim() ?? '';
  return {
    title: meta('meta[property="og:title"]') || doc.title.trim(),
    description: meta('meta[property="og:description"]') || meta('meta[name="description"]'),
  };
}

/**
 * ページを取得してタイトル・説明文を返す。
 * 多くのサイトは CORS で読めないので、失敗は null で返し、呼び出し側は手入力へ誘導する。
 */
export async function fetchPageMeta(url: string, timeoutMs = 6000): Promise<PageMeta | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) return null;
    const meta = parseMeta(await res.text());
    return meta.title || meta.description ? meta : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
