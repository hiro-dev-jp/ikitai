/** Pages Functions に渡される設定とバインディング */
export interface Env {
  DB: D1Database;
  /** Workers AI（かんたん登録の抽出）。wrangler.toml の [ai] で本番・プレビューとも設定する */
  AI?: Ai;
  /** Access のチームドメイン（例: チーム名.cloudflareaccess.com）。Pages のシークレットで設定する */
  ACCESS_TEAM_DOMAIN?: string;
  /** Access アプリケーションの AUD タグ。本番用・プレビュー用をカンマ区切りで */
  ACCESS_AUD?: string;
  /** ローカル開発専用。Access の設定がなく、localhost からのときだけ、このメールアドレスでログインしたことにする */
  DEV_AUTH_EMAIL?: string;
}
