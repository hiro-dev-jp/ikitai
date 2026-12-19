/** 登録からの経過を「3か月前に登録」のような短い文に */
export function elapsedLabel(createdAt: string, now = new Date()): string {
  const days = Math.floor((now.getTime() - new Date(createdAt).getTime()) / 86_400_000);
  if (days < 1) return '今日登録';
  if (days < 30) return `${days}日前に登録`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}か月前に登録`;
  return `${Math.floor(months / 12)}年以上前に登録`;
}

/** ISO 文字列を「2026/12/20」形式に */
export function formatDate(iso: string | null): string {
  if (!iso) return '';
  // 日付だけ（YYYY-MM-DD）は UTC と解釈されてずれるので、そのまま分解する
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m) return `${m[1]}/${Number(m[2])}/${Number(m[3])}`;
  const d = new Date(iso);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

/** 今日の日付を input[type=date] 用の YYYY-MM-DD で */
export function todayInput(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function mapUrl(name: string, area: string): string {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${name} ${area}`.trim());
}
