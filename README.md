# 家賃いくら？

TikTokの部屋ツアー動画に、当サイトが調べた家賃を添えて紹介するサイト。

- データ：Googleスプレッドシート「家賃いくら？ 物件リスト」の「公開用」タブ（ウェブに公開したCSV）
- 公開：Cloudflare Pages（GitHubと連携した自動デプロイ）

## 設定（functions/_lib/config.js）
- `SHEET_CSV_URL`：公開用タブのCSVのURL
- `LAUNCHED`：false のあいだは準備中ページを表示し、検索にも載せない
- `PREVIEW_KEY`：準備中でも `/?preview=この文字` を開くと本番の画面を確認できる（30日間）
- `COST`：初期費用の目安の前提

## ファイル
- `index.html` `assets/`：動画フィード・一覧・いいね
- `functions/bukken/[id].js`：物件ごとのページ（検索用）
- `functions/api/properties.js`：物件データ（JSON）
- `functions/eki/index.js`：駅の一覧（駅から探す）
- `functions/eki/[name].js`：駅ごとの家賃まとめ（物件が1件だけの駅は検索に載せない）
- `functions/_lib/page.js`：物件ページ・駅ページ共通の外枠、パンくずリスト（構造化データ付き）
- `functions/sitemap.xml.js`：サイトマップ（物件・2件以上ある駅）
- `functions/robots.txt.js`：robots.txt（本公開まではすべて検索に載せない）
- `functions/_middleware.js`：準備中モード
- `soon.html`：準備中ページ
- `about.html`：このサイトについて・プライバシーポリシー・お問い合わせ
