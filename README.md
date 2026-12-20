# 行きたい（行きたい場所ストック＆週末提案）

Instagram などで見つけたお店・おでかけ先を登録しておき、週末に条件（エリア・雨の日OK・駐車場あり・子連れOK など）を選ぶと候補を3件出してくれる、スマホ向けの PWA です。

- **家族共有版（Phase 2）**: 家族全員が同じリストを見て、登録・編集・削除できます。データの正本は Cloudflare D1、家族だけが入れるようにするのは Cloudflare Access（メールアドレス指定）。端末の IndexedDB はオフラインで見るためのキャッシュです。無料枠の範囲で運用し、APIキーは使いません
- 端末内版（Phase 1）: データを端末の中だけに持つ版。GitHub Pages（https://hiro-dev-jp.github.io/ikitai/）で動いていて、家族共有版への移行が済んだら案内表示に切り替えます
- AI抽出は「AIブリッジ方式」: アプリがプロンプトを用意し、ふだん使っている AI チャットに投稿文と一緒に渡して、返ってきた JSON をアプリに貼り付ける

仕様は [docs/spec.md](docs/spec.md)（端末内版）と [docs/ikitai-family-share-spec.md](docs/ikitai-family-share-spec.md)（家族共有版）、実装ブリーフは [docs/brief.md](docs/brief.md) と [docs/ikitai-family-share-brief.md](docs/ikitai-family-share-brief.md)、実装中に決めたことは [docs/decisions.md](docs/decisions.md) にあります。

## 必要なもの

- Node.js 20.19 以上、または 22.12 以上（Vite 7 の要件。開発時は 24 で確認）

## 起動（開発）

```powershell
npm install
npm run dev
```

表示された `http://localhost:5173/` を開きます。スマホの実機で見るときは `npm run dev -- --host` で起動し、同じ Wi‑Fi から PC の IP アドレスで開きます。

### API も含めて動かす（家族共有版）

画面だけなら `npm run dev` で十分ですが、API（`functions/` と `server/`）とデータベースも含めて動かすときは、Cloudflare のローカル環境（wrangler）を使います。データは PC の中（`.wrangler/`、git に入らない）に保存されます。

```powershell
Copy-Item .dev.vars.example .dev.vars
```

```powershell
npm run db:migrate:local
```

```powershell
npm run build
```

```powershell
npm run cf:dev
```

`http://localhost:8788/` を開きます。ローカルでは Access がないので、`.dev.vars` の `DEV_AUTH_EMAIL`（架空のアドレス）でログインしたことになります。

## テスト・型チェック

```powershell
npm test
```

```powershell
npm run typecheck
```

テストは純粋関数が中心です（提案ロジック・AIブリッジの JSON 取り込み・キーワード辞書・絞り込み・バックアップ）。API のテスト（`server/*.test.ts`）は Node.js 内蔵の SQLite で D1 を代用し、テスト用の鍵で署名した JWT で認証を確かめます（Node.js 22.13 以上が必要）。

## ビルド

```powershell
npm run build
```

`dist/` に静的ファイル一式（Service Worker・マニフェスト・アイコンを含む）ができます。できたものの確認は次のコマンドで行います。

```powershell
npm run preview
```

## デプロイ（静的ホスティング）

`dist/` の中身をそのまま置けば動きます。`base: './'`（相対パス）でビルドしているので、`https://ユーザー名.github.io/ikitai/` のようなサブパスでも設定変更なしで動きます。

- **GitHub Pages**: https://hiro-dev-jp.github.io/ikitai/ 。家族共有版への移行後は、`notice/` の案内ページ（家族共有版への誘導）だけを置く。`.github/workflows/deploy.yml` を手動で実行すると公開される（Actions →「Deploy notice to GitHub Pages」→ Run workflow、main のみ）。切り替えるまでは端末内版の最後の公開が残っている
  - `notice/sw.js` は、前の版をホーム画面に追加していた端末で古い画面が出続けないよう、前の版の Service Worker を置き換えて消すためのもの。遅れて開かれる端末のために、公開したまま残しておく
- **Cloudflare Pages**（家族共有版の配信先）: 下の「家族共有版のセットアップ」を参照

PWA（ホーム画面に追加・オフライン表示）は HTTPS で配信したときに有効になります（`localhost` は例外的に HTTP でも可）。

## 家族共有版のセットアップ（Cloudflare Pages ＋ Access）

家族共有版（Phase 2。仕様は [docs/ikitai-family-share-spec.md](docs/ikitai-family-share-spec.md)）は Cloudflare Pages で配信し、Cloudflare Access で家族だけが入れるようにします。すべて無料枠の範囲です。

- 公開URL（予定）: `https://ikitai.pages.dev/`。プロジェクト名が取れなかった場合は、実際の名前に読み替えてください
- **家族のメールアドレスは Cloudflare の管理画面にだけ登録し、このリポジトリやコードには書きません**
- **Access は本番URL（`ikitai.pages.dev`）と、`*.ikitai.pages.dev` のすべてのURL（デプロイごとのプレビュー・ブランチ別URL）にかけます。** Pages のプレビューURLは、何もしないと誰でも見られます
- バックアップの JSON（家族のデータ）は、このリポジトリのフォルダの外に保存してください

### 1. Pages プロジェクトを作る（GitHub 連携）

1. Cloudflare ダッシュボード → Workers & Pages → 作成 → Pages →「Git に接続」
2. GitHub を選び、Cloudflare の GitHub App を入れる。入れる先は `hiro-dev-jp`、リポジトリは「選択したリポジトリのみ」で `ikitai` だけにする
3. `hiro-dev-jp/ikitai` を選んで、次のとおり設定する
   - プロジェクト名: `ikitai`（これが `ikitai.pages.dev` になる）
   - 本番ブランチ: `main`
   - フレームワーク: なし（Vite を選んでもよい）
   - ビルドコマンド: `npm run build`
   - ビルド出力ディレクトリ: `dist`
   - Node.js の版はリポジトリの `.node-version`（22）が使われる
4.「保存してデプロイ」。以後、main に push するたびに本番が、それ以外のブランチに push するたびにプレビューが作られる

この時点ではサーバーに家族のデータはありません（データはまだ各端末の中だけ）。それでも、次の Access を設定するまでは URL を家族に案内しないでください。

### 2. Access で家族だけが入れるようにする

Cloudflare の公式手順（[Pages の既知の問題「Enable Access on your *.pages.dev domain」](https://developers.cloudflare.com/pages/platform/known-issues/)）に沿って、**本番用とプレビュー用の2つの Access アプリケーション**を作ります。どちらにも同じ「家族」のポリシーを付けます。

**2-1. Zero Trust の準備（初回だけ）**

1. Cloudflare ダッシュボードの「Zero Trust」を開く。初回はチーム名（ログイン画面の `チーム名.cloudflareaccess.com` になる）を決めて Free プランを選ぶ。支払い方法の登録を求められる場合がありますが、Free プランは0円です
2. 設定 → 認証 → ログイン方法に「ワンタイム PIN」（メールに届くコードでログイン）があることを確認する

**2-2. プレビュー用を作り、本番用に作り替える**

1. Workers & Pages →「ikitai」→ 設定 → 一般 →「プレビュー アクセス」の「プレビューを制限」（英語表示では Enable access policy）。`*.ikitai.pages.dev`（プレビュー）を守る Access アプリケーションが自動で作られる
2. 同じ画面のアクセスポリシーの「管理（Manage）」から Zero Trust の Access → アプリケーション → ikitai のアプリケーションを開き、「構成（Configure）」
3. 公開ホスト名（Public hostname）のサブドメイン欄の `*` を消す。アプリケーション名を `いきたい（本番）` に変えて保存する（名前が同じだとエラーになることがある）。これでこのアプリケーションは本番の `ikitai.pages.dev` を守るものになる
4. ポリシーを「家族だけ許可」にする: ポリシー名 `家族`、アクション 許可（Allow）、含める（Include）→ メール（Emails）→ 家族のメールアドレスを1つずつ入れる。自動で作られた既存ポリシーがあれば、それを編集してこの内容にする（ほかの人を許可する条件が残らないようにする）
5. セッション時間は `1か月` など（短いほど再ログインが増える）

**2-3. プレビュー用を作り直す**

1. Workers & Pages →「ikitai」→ 設定 → 一般 →「プレビューを制限」をもう一度押す。プレビュー用（`*.ikitai.pages.dev`）のアプリケーションがあらためて作られる
2. そのアプリケーションのポリシーも 2-2 の 4 と同じ「家族」にする（2026-12 時点では、自動で作られるポリシーは再利用可能ポリシーで、2回目も同じものが付く。その場合は Access → ポリシー で1つ編集すれば本番・プレビューの両方に効く。名前は自分で `いきたい（プレビュー）` にしておくと見分けやすい）
3. Access → アプリケーション に、`ikitai.pages.dev`（本番）と `*.ikitai.pages.dev`（プレビュー）の2つがあることを確認する

**2-4. API 用の値を控える**

2つのアプリケーションそれぞれの概要にある「アプリケーション オーディエンス（AUD）タグ」と、チームドメイン（`チーム名.cloudflareaccess.com`）を控える。API（ステップ2以降）がログインを検証するときに使う。秘密情報ではありませんが、リポジトリには書かず Pages の環境変数に入れます（後述）。

**2-5. Google でログインできるようにする（2026-12-20 設定済み）**

メールのワンタイム PIN に加えて、Google アカウントでログインできるようにします。Google のログインは長く保たれるので、再ログインの手間が減ります。

1. Google Cloud（https://console.cloud.google.com/ ）でプロジェクト `cloudflare-access` を作る（無料トライアル・カード登録は不要）
2. Google Auth Platform（「OAuth 同意画面」で検索）→ 概要 →「開始」: アプリ名 `行きたい`、対象は **外部**、連絡先は自分のアドレス。公開ステータスは **テスト中** のまま
3. 対象 → テストユーザー に、家族の Google アカウントのアドレスを追加する（Access のポリシー「家族」と同じアドレス）。テスト中は、ここにない人は Google でログインできない
4. クライアント →「OAuth クライアントを作成」: 種類 **ウェブ アプリケーション**、名前 `Cloudflare Access`
   - 承認済みの JavaScript 生成元: `https://チーム名.cloudflareaccess.com`
   - 承認済みのリダイレクト URI: `https://チーム名.cloudflareaccess.com/cdn-cgi/access/callback`（末尾スラッシュなしで完全一致）
5. 表示されたクライアント ID とシークレットを、Zero Trust → 統合 → ID プロバイダー → 追加 → **Google** の App ID・Client Secret に直接貼って保存（チャット・リポジトリ・メモには書かない）。設定画面の下の「テスト（Test）」で接続を確かめる
6. Access → アプリケーション → 本番・プレビューの **両方** で「ログイン方法」に Google を足して保存する。家族全員が Google で入れると確かめるまで、ワンタイム PIN も残す

- Chrome の自動翻訳がかかると、ボタン名が崩れる（Test →「結果」、Cancel →「クーポン」、Instant Auth →「ポーランド語の認証」など）
- `redirect_uri_mismatch` は URI の綴り違い。特定の家族だけ入れないときは、テストユーザーへの追加漏れか、ポリシーのアドレス違い

### 3. 家族以外が入れないことを確かめる

家族への URL 案内やデータの移行は、ここを確認してから行います。確認する URL は次の3種類です。

- 本番: `https://ikitai.pages.dev/`
- プレビュー（デプロイごと）: Pages の「デプロイ」一覧にある `https://xxxxxxxx.ikitai.pages.dev/`
- ブランチ別: main 以外のブランチに push したときにできる `https://ブランチ名.ikitai.pages.dev/`（ブランチがなければ省略）

それぞれで次を確かめます。

1. シークレットウィンドウで開く → 行きたいの画面ではなく Cloudflare のログイン画面が出る
2. 家族として登録していないメールアドレスを入れる → コードが届かず入れない
3. 家族のメールアドレスでログインする → 行きたいの画面が開く（全員を締め出す設定になっていないことの確認）
4. PC のターミナルで次を実行し、`302` で `cloudflareaccess.com` に転送される（ログインなしで画面やデータが返ってこない）。`/api/places` はステップ2で API ができる前から、Access がかかっているかの確認に使えます

```powershell
curl.exe -sI https://ikitai.pages.dev/
```

```powershell
curl.exe -sI https://ikitai.pages.dev/api/places
```

プレビュー・ブランチ別の URL も、上の2行の `ikitai.pages.dev` を置き換えて同じように確認します。

### 4. D1（家族共有のデータベース）を作る

本番用 `ikitai` と、プレビュー用 `ikitai-preview` の2つを作ります。プレビュー（main 以外のブランチ）は別のデータベースを使うので、作りかけのコードが家族のデータを壊すことはありません。

1. PC で次を実行し、表示される `database_id` を控える（wrangler に Cloudflare アカウントでログインしておく: `npx wrangler login`）

```powershell
npx wrangler d1 create ikitai
```

```powershell
npx wrangler d1 create ikitai-preview
```

2. `wrangler.toml` の2つの `database_id` を、控えた ID に書き換えてコミットする。データベースの ID は秘密情報ではありません（Cloudflare アカウントにログインしていないと使えない）。**2026-12-20 に作成済みで、`wrangler.toml` にも反映済み**（作り直すときだけ 1〜3 を行う）
3. テーブルを作る

```powershell
npx wrangler d1 migrations apply ikitai --remote
```

```powershell
npx wrangler d1 migrations apply ikitai-preview --remote --env preview
```

Pages からデータベースへの紐付け（バインディング `DB`）は `wrangler.toml` に書いてあるので、管理画面での設定は要りません。

### 5. API のログイン検証の設定（シークレット）

API は Access の JWT を検証してから動きます。検証に使う値を、Pages の **本番とプレビューの両方** に「シークレット」として入れます（リポジトリには書きません）。

1. Workers & Pages →「ikitai」→ 設定 → 変数とシークレット →「追加」で、種類を「シークレット」にして次の2つを入れる。本番（Production）とプレビュー（Preview）の両方に同じ値を入れる
   - `ACCESS_TEAM_DOMAIN`: 2-4 で控えたチームドメイン（例: `チーム名.cloudflareaccess.com`）
   - `ACCESS_AUD`: 2-4 で控えた AUD タグ2つを、カンマでつないだもの（本番用,プレビュー用）
2. シークレットは次のデプロイから効くので、デプロイ一覧の最新の本番デプロイで「再試行（Retry deployment）」する
3. 家族のアドレスでログインした状態で `https://ikitai.pages.dev/api/places` を開き、`{"places":[...],"cursor":...}` が出ることを確認する。`not_configured` が出たら 1 の設定が足りていない

- `DEV_AUTH_EMAIL`（ローカル開発用）は Pages には **入れません**。入れても localhost 以外では無視しますが、混乱のもとになります
- Access の設定がないと、API は誰に対してもエラー（500）を返し、データを出しません

### 6. 端末内版からの移行

仕様書6章の手順です。1〜5 が済んでいる前提です。

1. **端末内版でバックアップを取る**: いま使っている端末で https://hiro-dev-jp.github.io/ikitai/ を開き、ストック →「⚙ データのバックアップ」→「JSONで書き出す」。ファイルはリポジトリの外に保存する（このファイルがそのまま移行元兼バックアップになる）
2. **家族以外が入れないことを先に確かめる**: 上の「3. 家族以外が入れないことを確かめる」を、本番・プレビューの両方で済ませる
3. **取り込む**: 家族共有版 `https://ikitai.pages.dev/` に家族のアドレスでログイン → ストック →「⚙ データのバックアップ」→「JSONファイルを取り込む」で 1 のファイルを選び「追加する」。「◯件を追加しました」の件数が、端末内版のストックの件数と同じことを確かめる
4. **内容を確かめる**: ストックの件数・いくつかの場所の詳細（タグ・行った日・感想）が端末内版と同じこと。家族共有版で「JSONで書き出す」も試し、書き出せること
5. **家族の端末で確かめる**: 各自のスマホで `https://ikitai.pages.dev/` を開いてログイン → ホーム画面に追加 → ホーム画面のアイコンから開いて一覧が出ること
6. 問題なければ、GitHub Pages（端末内版）を案内表示に切り替える（ステップ5）

- 同じファイルを2回取り込んでも増えません（同じIDは上書きしない）
- 複数の端末に別々のデータがある場合は、それぞれで書き出して順に取り込めば足し合わされます（同じ場所を別々に登録していた場合は、IDが違うので2件になります。あとで片方を削除してください）

### 家族の追加・削除

- **追加**: Zero Trust → Access → アプリケーション で、本番とプレビューの **両方** のポリシー「家族」にメールアドレスを足して保存する。Google でログインする人は、Google Cloud の テストユーザー にも同じアドレスを足す（2-5）。追加された人は、URL を開いてそのアドレスでログインすれば使える
- **削除**: 両方のポリシーからメールアドレスを消して保存する。すでにログインしている端末はセッション時間が切れるまで入れてしまうので、Zero Trust → マイチーム → ユーザー からその人を選び「セッションを取り消す」も行う
- 削除やセッション取り消しで止まるのはサーバーへのアクセス（最新データの取得・登録・編集）です。**その人の端末にすでに保存されている画面とデータ（オフライン用のキャッシュ）は消えません。** 端末からも消す必要があるときは、その端末のブラウザ設定でサイト `ikitai.pages.dev` のデータを削除し、ホーム画面のアイコンも削除してもらってください
- Access の無料枠は50人まで（ログインしたことのある人の数で数える）。使わなくなった人はユーザー一覧から削除すると枠が空く

## 使い方

### 登録（3つの入口）

登録タブ上部の切り替えで選びます。必須は場所名だけです。

1. **手入力**: フォームに入れて登録。場所名やメモに「駐車場」「子連れ」などがあると、タグ・カテゴリの候補ボタンが出ます（押したときだけ反映）
2. **AIから**（AIブリッジ）: 下の手順
3. **URLから**: URL を貼ると、取得できればページのタイトルと説明文を入れます。多くのサイトは外部から読み取れない（CORS）ので、その場合は URL だけ入れたフォームで手入力に進みます

### AIブリッジの使い方

1. 登録 →「AIから」→「抽出プロンプトをコピー」
2. ふだん使っている AI チャット（ChatGPT・Claude・Gemini など、どれでも）に、コピーしたプロンプトと、お店の投稿文（またはスクリーンショット）を一緒に送る
3. 返ってきた JSON をまるごとコピーして、アプリの貼り付け欄に貼り、「読み込んで確認する」
4. 1件ずつ確認・修正して「保存」または「スキップ」。複数の場所をまとめて送れば、まとめて取り込めます

- AI の自信が低い項目（confidence が「低」・欠けている・空欄）は、枠と「要確認」で目立たせます
- ```json のようなコードブロック記号や、前後の説明文が付いていても読めます
- 形式が崩れていても落ちず、エラーと貼り直しの案内が出ます
- **家族の顔や自宅が写った写真など、私的なスクリーンショットは AI チャットに送らないでください**

### 週末提案

ホームで条件（エリア・カテゴリ・雨の日OK／駐車場あり／子連れOK・まだ行っていない場所だけ）を選んで「候補を出す」。行きたい度と登録の古さ（埋もれ防止）を加味して3件を抽選し、それぞれ「なぜ出たか」を表示します。「別の候補」で再抽選できます（直近7日に出した場所は出にくくなります）。

### 家族で使うときのふるまい

- **開いたとき・アプリに戻ったとき・オンラインに戻ったとき** に、家族の更新を取りに行きます（リアルタイムではありません）
- **オフラインのとき** は、端末に保存されている一覧・詳細を見られます。登録・編集・削除をしようとすると「接続が必要」と表示されます（オフラインでの書き込みはできません）
- **同じ場所を2人が同時に編集したとき** は、後から保存した人に「他の人が更新しました。再読み込みしてください。」と出ます。先に保存した内容は消えません。後から保存しようとした人の入力もすぐには消えず、「最新の内容を読み込む」を押すと、最新の内容がフォームに入り、自分の入力は下に控えとして残ります
- **ログインの有効期限が切れたとき** は、画面の上に「ログインし直す」が出ます。押すと Cloudflare のログイン画面を経由して、見ていた画面に戻ります
- 週末提案の「直近7日に出した場所は出にくく」は、端末ごとの記録です（家族の誰かが提案しても、自分の候補には影響しません）

### バックアップと復旧

- **書き出し**: ストック画面のいちばん下「⚙ データのバックアップ」→「JSONで書き出す」。家族で共有しているリスト全体が、端末内版と同じ形式の JSON になります（作成者のメールアドレスは入りません）。定期的に書き出して、リポジトリの外（クラウドストレージなど）に保存してください
- **取り込み**: 同じ場所から JSON を選ぶと、家族のリストに **追加** します。同じデータ（同じID）がすでにあるものは上書きしません。端末内版から書き出した JSON もそのまま取り込めます
- **復旧**: リストが壊れた・消えたときは、保存しておいた JSON を取り込みます
- **誤って削除した場所を戻す**: サーバーでは削除フラグが立っているだけで、同じIDのまま残っています（そのため JSON の取り込みでは戻りません）。Cloudflare ダッシュボード → D1 →「ikitai」→ コンソールで、まず削除した場所を探し、

```sql
SELECT id, name, deleted_at, updated_by FROM places WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC;
```

  戻したい場所の id を入れて次を実行すると、各端末で次に開いたときに戻ります

```sql
UPDATE places SET deleted_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1 WHERE id = 'ここにid';
```

## フォルダ構成

```
src/
├── App.tsx              画面の切り替え（ルーティングライブラリなし）
├── db.ts                Dexie（IndexedDB）と保存処理
├── types.ts             データモデル
├── screens/             ホーム・ストック・登録・履歴・詳細・編集
├── components/          フォーム・AIブリッジ・URL・バックアップなど
├── extract/             抽出処理（プロンプト・JSON取り込み・キーワード辞書・URL取得）。将来 API に差し替えるときはここ
└── lib/                 提案ロジック・絞り込み・バックアップ・表示用の小物
functions/api/[[path]].ts  Pages Functions の入口（/api/* をすべて受ける）
server/
├── router.ts            API の振り分け。先に Access のログインを確かめる
├── auth.ts              Access の JWT 検証（署名・発行者・AUD・期限）
├── validate.ts          入力の検証（カテゴリ・タグなどは決まった値だけ）
└── places.ts            一覧（差分）・登録・更新（version 競合で 409）・削除フラグ・取り込み
migrations/              D1 のテーブル定義
```

### API

| API | 内容 |
|---|---|
| `GET /api/places?since=ISO日時` | since 以降に更新・削除されたものを返す（since なしは全件、削除済みも含む）。次回の since には、返ってきた `cursor` を使う |
| `POST /api/places` | 登録。作成者・日時・version はサーバーが付ける |
| `PUT /api/places/:id` | 更新（人が編集する項目をすべて送る）。`version` が古いと 409「他の人が更新しました。再読み込みしてください」 |
| `DELETE /api/places/:id?version=N` | 削除フラグを立てる。version を付けると食い違いで 409 |
| `POST /api/import` | 端末内版のバックアップ JSON を取り込む。同じ ID がすでにあれば上書きしない |
