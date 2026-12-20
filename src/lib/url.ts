/** URL を正規化する。スキームがなければ https:// を補い、http(s) 以外は空にする（画面とサーバーの両方で使う） */
export function normalizeUrl(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

/** 貼られたのが URL だけ（空白なしの http(s)://…）なら、その URL。文の中に URL があるだけなら null（文として読む） */
export function onlyUrl(text: string): string | null {
  const t = text.trim();
  return /^https?:\/\/\S+$/i.test(t) ? t : null;
}
