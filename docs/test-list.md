# テストリスト

本ドキュメントは、PodQueueアプリケーションで実装すべきテストをリスト化したものです。

## テスト方針

- カバレッジだけを追い求めず、開発者が認知・管理できる範囲に留める
- 正常系を中心にテストを実装
- 異常系は必要最低限のものに限定
- 1人開発のため、過度な品質は追求しない
- 外部リソース中心でモック中心になるテストは見送る

---

## 実装済みテスト

### ユーティリティ関数 (`lib/utils.ts`)

#### `detectPlatform`
- [x] YouTube URLを正しく判定できる (`youtube.com`, `youtu.be`)
- [x] Spotify URLを正しく判定できる
- [x] NewsPicks URLを正しく判定できる (`newspicks.com`, `npx.me`)
- [x] Pivot URLを正しく判定できる
- [x] テレ東Biz URLを正しく判定できる
- [x] 未知のURLは `other` を返す

#### `getPlatformLabel`
- [x] 各プラットフォームに対応するラベルを正しく返す
- [x] null/undefinedの場合は「その他」を返す

#### `getPriorityLabel`
- [x] high/medium/lowに対応するラベル（高/中/低）を正しく返す

#### `getPriorityOrder`
- [x] 優先度を正しいソート順（high:0, medium:1, low:2）で返す

### URL解析関数 (`lib/metadata/fetcher.ts`)

#### `extractYouTubeVideoId`
- [x] 標準形式 (`youtube.com/watch?v=xxx`) からIDを抽出できる
- [x] 短縮形式 (`youtu.be/xxx`) からIDを抽出できる
- [x] Shorts形式 (`youtube.com/shorts/xxx`) からIDを抽出できる
- [x] Live形式 (`youtube.com/live/xxx`) からIDを抽出できる
- [x] 無効なURLの場合はnullを返す

#### `extractSpotifyId`
- [x] エピソードURLからtype(`episode`)とIDを抽出できる
- [x] 番組URLからtype(`show`)とIDを抽出できる
- [x] 無効なURLの場合はnullを返す


### コンポーネント - フィルタリング・並び替え (`lib/podcast-filters.ts`)

ロジック部分のみ。UI表示は手動確認やE2Eでカバー可能。
テスト可能にするため、フィルタリング・並び替えロジックを `lib/podcast-filters.ts` に純粋関数として抽出。

- [x] 視聴状態フィルタ（すべて/未視聴/視聴済み）が正しく動作する
- [x] 優先度フィルタが正しく動作する
- [x] 並び替え（追加日順/優先度順）が正しく動作する

### 視聴統計 (`app/podcasts/stats/actions.ts`)

視聴統計の取得ロジックのテスト。Supabaseクライアントはモック化。

#### `getStats`
- [x] 統計オブジェクトが正しい構造を持つ（total, today, thisWeek, thisMonth, dailyStats, weeklyStats, monthlyStats, platformStats, averagePerDay, averagePerWeek）
- [x] total, today, thisWeek, thisMonth, averagePerDay, averagePerWeekが数値型である
- [x] dailyStats, weeklyStats, monthlyStats, platformStatsが配列型である
- [x] dailyStatsが30日分のデータを返す
- [x] weeklyStatsが12週分のデータを返す
- [x] monthlyStatsが12ヶ月分のデータを返す

### 興味プロファイルの合成 (`lib/recommendation/profile.ts`)

#### `buildProfile`
- [x] 負例がない場合は正例を正規化して返す
- [x] 負例方向の成分がgamma分だけ差し引かれる
- [x] 正例・負例のノルムの大きさに結果が左右されない（正規化されている）
- [x] gammaが0のときは負例が無視される
- [x] 負例がゼロベクトルでもNaNを返さない

### レコメンド通知のpostback (`lib/line/postback.ts`)

#### `parseDislikePostbackData`
- [x] `buildDislikePostbackData` が生成したdataから動画IDを取り出せる
- [x] dislike以外のactionはnullを返す
- [x] 動画IDを含まないdataはnullを返す

---


### Notion出力 (`lib/notion/notion.ts`)

#### `generateNotionMarkdown`
- [x] フロントマターを先頭のyamlコードブロックにする
- [x] 説明文の改行・記号を文字どおり表示できる形にする
- [x] 説明文のURLをリンクにし、2000文字を超えるURLは文字だけ残す
- [x] 要約の見出しと入れ子リストを維持する
- [x] サムネイルの代替テキストの記号をエスケープする

## 見送っているテスト

以下は実装コストに対してテスト価値が低い、または他のテストでカバーされる。

### `fetchMetadata` (`lib/metadata/fetcher.ts`)

外部API（YouTube, Spotify, OGP）呼び出しが中心。ほぼモックになるため価値が薄い。
URL解析のコアロジックは `extractYouTubeVideoId` / `extractSpotifyId` のテストでカバー済み。

### API Route `/api/fetch-metadata`

`fetchMetadata` を呼び出すだけの薄いラッパー。`fetchMetadata` のテストと重複するため不要。

### LINE Webhook (`/api/line-webhook`)

署名検証・外部API・DB操作が複雑に絡み合う。ほとんどがモックになるためテストコストが高い割に得られる安心感が少ない。
実際の動作確認は手動またはステージング環境で行う方が効率的。

### コンポーネント - UI表示・操作

以下は手動確認またはE2Eテストでカバーする方が効率的。

- `AddPodcastForm`: フォーム入力・送信の統合テスト
- `PodcastCard` / `PodcastListItem`: 表示・操作のテスト
- グリッド/リスト表示切替

### 認証関連

Supabase Authに依存し、ほぼモックになる。実際のログインフローは手動確認で十分。

- ログインページのフォーム動作
- 認証状態によるリダイレクト

