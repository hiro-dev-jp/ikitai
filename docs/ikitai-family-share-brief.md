# 「いきたい」家族共有版（Phase 2）実装ブリーフ

仕様: `ikitai-family-share-spec.md`（v2.0）。Phase 1の仕様・ブリーフ（リポジトリ `docs/spec.md` / `docs/brief.md`）も併せて参照すること。
体制: Claude Code主担当＋Codex相談役（ステップの区切りでレビュー）。編集は主担当のみ。

## 技術構成

- 既存: Vite + React + TypeScript、Dexie（IndexedDB）、vite-plugin-pwa、Vitest
- 追加: Cloudflare Pages（配信）＋ Pages Functions（`/api/*`）＋ D1（SQLite系）
- 認証: Cloudflare Access（メールアドレス指定）。アプリ側でパスワードを持たない
- APIキー・秘密情報をコードやリポジトリに入れない。家族のメールアドレスも書かない
- サンプルデータは架空の店名のみ

## API（Pages Functions）

- `GET /api/places?since=<ISO日時>`: 差分取得（削除フラグ含む）
- `POST /api/places`: 登録
- `PUT /api/places/:id`: 更新。`version` が古ければ409を返し、画面で「他の人が更新しました。再読み込みしてください」と出す
- `DELETE /api/places/:id`: 削除フラグ（`deleted_at`）を立てる
- `POST /api/import`: 既存JSONの一括取り込み（移行用。IDが同じものは上書きしない）

約束事:
- 全APIでAccessの認証情報（JWT／メールアドレスヘッダー）を検証してから処理する
- 入力バリデーションは現行AIブリッジJSONパースと同じ約束（カテゴリ・タグの列挙チェック）をサーバー側でも行う
- `created_by` / `updated_by` はAccessのメールアドレスからサーバー側で付ける（クライアント申告を信用しない）
- `version` は更新のたびに+1。409時はデータを変更しない

## フロント側

- IndexedDBはキャッシュとして残す。起動時・画面復帰時に差分取得して更新
- 書き込みはAPI経由のみ。成功後にキャッシュへ反映
- オフライン時は閲覧のみ。書き込み操作では「接続が必要」と分かる表示
- 409時は再読み込みを促す表示。入力中の内容は失わせない工夫をする
- Accessセッション切れ（APIが認証エラー／リダイレクト）時は再ログイン導線を出す

## 実装ステップ（各ステップで動く状態を保つ）

1. Pages配信への移行（APIなし・現行機能のまま）＋Access設定手順をREADMEに記録
   - Accessは本番・`*.pages.dev`・プレビューURLすべてにかける手順を明記
2. D1スキーマとマイグレーション、API（CRUD＋差分取得＋import）＋テスト
   - 認証検証、バリデーション、version競合（409）をテスト対象に含める
3. フロントの保存先差し替え（IndexedDBキャッシュ＋API書き込み、409・オフライン表示）
4. 既存JSONインポートと移行確認、PWA再ログイン導線の確認
5. 家族実機確認、GitHub Pages側を案内表示に切り替え

各ステップの区切りでCodexレビュー。特にステップ2の認証検証とステップ3の競合処理。

## テスト対象

- APIのバリデーション（不正なカテゴリ・タグ・必須欠け）
- version競合で409になり、データが変わらないこと
- 差分取得（since以降の更新と削除フラグが返ること）
- importで既存IDを上書きしないこと
- 認証情報がない／不正なリクエストを拒否すること

## 受け入れ条件

仕様書8章のとおり。加えて、READMEに次を記録すること。
- Cloudflare Pages / D1 / Accessのセットアップ手順（再現できる粒度）
- 家族の追加・削除の手順（Accessポリシー編集）
- バックアップ（JSONエクスポート）と復旧の手順
