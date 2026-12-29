# PodQueue

## 言語設定

常に日本語で回答してください。

## サービスレベル

少人数向けの個人開発アプリだが、ポートフォリオとして第三者に見せることを想定している。コードの読みやすさや設計の妥当性は意識しつつ、過度なエンジニアリングは避ける

## 実装方針

- 過度に高品質な実装は不要。
- 必要な要件をよく考え最小のコードで要件を達成することが望ましい。
- 開発者は1人。自分が使う上で最低限のエラーハンドリングやセキュリティ対応を行う
- 病的なまでの正確さよりも、常にシンプルさを優先すること。
- YAGNI、KISS、DRYを徹底せよ。
- サイクロマチック複雑度（循環的複雑度）を増大させずに済む場合を除き、後方互換性のためのシムやフォールバックパスは設けないこと。

## テスト方針

- カバレッジだけを追い求めず、開発者が認知・管理できる範囲に留める
- 正常系を中心にテストを実装
- 異常系は必要最低限のものに限定
- 1人開発のため、過度な品質は追求しない
- 外部リソース中心でモック中心になるテストは見送り、`scripts/local/` の結合テストで確かめる
- テストフレームワーク: Vitest + Testing Library + happy-dom、結合テストは `scripts/local/`、画面操作はPlaywright

### 変更に合わせた検証

- 機能追加では、新しい振る舞いを検証するテストを追加・更新する。既存のテストで十分なら、どのテストで確認できるかをPRに書く
- 不具合修正では、まず修正前に失敗する再現テストを書き、修正後に通ることを確認する
- 外部APIを追加するときは `scripts/local/fakes.ts` に代替応答を足す。未登録の通信は検査が失敗する
- APIルート・cron・webhookなどの新しい処理経路は `scripts/local/scenarios.ts` の結合テスト、画面操作は `e2e/` を検討する。既存のシナリオで確認できるなら増やさない
- テーブルを足したら `dataIsolation` が検証用の行を要求する。本人だけが読み書きできることを確かめるため、行を追加する
- 本番のコードにテスト用の分岐を作らない

## アプリ概要

PodQueueは、ポッドキャストをプラットフォーム横断で一元管理するためのWebアプリケーション。YouTube、Spotify、NewsPicks等のコンテンツを「あとで聴く」リストとして管理する。

## ディレクトリ構成

- `app/` — Next.js App Routerのページ・APIルート
  - `app/api/` — APIエンドポイント（LINE webhook、Google OAuth、Google Drive等）
  - `app/podcasts/` — ポッドキャスト一覧・詳細ページ
  - `app/settings/` — 設定ページ
  - `app/samples/` — サンプルポッドキャストページ
- `components/` — UIコンポーネント（`components/ui/` はshadcn/ui自動生成）
- `lib/` — ビジネスロジック・ユーティリティ
  - `lib/supabase/` — Supabaseクライアント（client/server/admin）
  - `lib/gemini/` — Gemini AI連携（タグ生成、要約、embedding生成）
  - `lib/google/` — Google Drive/OAuth連携
  - `lib/metadata/` — URLからのメタデータ取得
  - `lib/line/` — LINE Messaging API連携（reply/push、webhookイベントごとのハンドラ）
  - `lib/youtube/` — YouTube Data APIでの動画・チャンネル新着取得
  - `lib/recommendation/` — レコメンド対象の選定ロジックと興味プロファイルの合成
- `hooks/` — カスタムReact hooks
- `scripts/` — DBマイグレーション・ユーティリティスクリプト
  - `scripts/local/` — 外部サービスなしで動かすための起動処理、代替応答、結合テスト
- `e2e/` — Playwrightのブラウザテスト
- `supabase/` — ローカル検証用のSupabase設定（本番には紐付けない）
- `docs/adr/` — 設計判断の記録（検討した選択肢と決定の経緯）

## 設計判断の記録

複数案を比較して決めた設計は `docs/adr/` に残す。該当箇所を変更する前に読むこと。

- [ADR 0001: レコメンドの負例をプロファイルベクトルの補正で扱う](docs/adr/0001-recommendation-negative-feedback.md)
- [ADR 0002: Notionへの出力に公式のMarkdown入力を使う](docs/adr/0002-notion-markdown-input.md)
- [ADR 0003: 外部サービスを使わずに、入口から保存・通知までを検証する](docs/adr/0003-offline-verification.md)

## 実装手順

1. 実装計画を立てる。セッション内ですでにプランニングが終わっている場合は不要
2. コードを実装する
3. テストコードを実装する
4. `sfw pnpm install` でSocket Firewallを通して依存関係を更新する
5. pnpm run test でテストを行う
6. pnpm run check を実行し、lint/format/typecheck/knipが通ることを確認する。PR前は `sfw pnpm run verify` で一括検証する
7. ドキュメント(AGENTS.md/CLAUDE.md, README.md)を更新する

## コマンド

```bash
pnpm run dev          # 開発サーバー起動
sfw pnpm install      # 依存関係インストール（Socket Firewall経由）
sfw pnpm run build        # ビルド
sfw pnpm run test         # テスト実行（vitest run）
pnpm run test:watch   # テスト監視モード
sfw pnpm run check        # formatting + linting + typecheck + knip（CI前に必ず実行）
sfw pnpm run lint         # Biome lint（--write付き）
sfw pnpm run format       # Biome format（--write付き）
sfw pnpm run typecheck    # tsc --noEmit
sfw pnpm run knip         # 未使用コード検出

# 外部サービスを使わない検証（Dockerが必要。初回は sfw pnpm exec playwright install chromium --only-shell）
sfw pnpm run verify            # check・単体・結合・ブラウザをまとめて実行
pnpm run dev:local             # 検証用データで開発サーバーを起動（http://127.0.0.1:3100）
pnpm run reset:local           # 起動中のdev:localのデータを初期状態に戻す
sfw pnpm run build:local       # 結合・ブラウザテストの前に必要なビルド
sfw pnpm run test:integration  # 結合テスト（末尾にシナリオ名を付けると1件だけ実行）
sfw pnpm run test:e2e          # ブラウザテスト
sfw pnpm run test:mutation     # 純粋関数の変異検査（CIでは週次）
pnpm run stop:local            # ローカルSupabaseを停止し、データも消す
```

## 技術スタック

- **フレームワーク**: Next.js 16 (App Router), React 19
- **UI**: shadcn/ui (new-york), Tailwind CSS 4, Radix UI, sonner
- **DB/認証**: Supabase (PostgreSQL + Auth)
- **AI**: Vercel AI SDK + Google Gemini
- **Linter/Formatter**: Biome（ESLint/Prettierは不使用）
- **テスト**: Vitest + Testing Library + happy-dom
- **パスエイリアス**: `@/*` でルートからのインポート

## コードスタイル

- Biomeで統一（`biome.json`参照）
- インデント: スペース2、行幅: 110
- ダブルクォート、セミコロンなし（ASI）、末尾カンマES5
- `components/ui/` はshadcn/ui自動生成のためlint対象外

## 環境変数

```
# 必須
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY

# Google Drive連携
GOOGLE_OAUTH_CLIENT_ID
GOOGLE_OAUTH_CLIENT_SECRET
ENCRYPTION_KEY              # リフレッシュトークン暗号化用（node scripts/generate-encryption-key.mjsで生成）

# AI機能
GEMINI_API_KEY

# YouTube Data API（メタデータ取得・レコメンドの新着取得）
YOUTUBE_API_KEY

# LINE連携
LINE_MESSAGING_CHANNEL_SECRET
LINE_MESSAGING_CHANNEL_ACCESS_TOKEN

# レコメンド（Vercel Cron）
CRON_SECRET                 # /api/cron/recommend の認証用
RECOMMEND_SCORE_THRESHOLD   # オプション、類似度閾値（デフォルト0.5）
RECOMMEND_DISLIKE_WEIGHT    # オプション、「興味なし」の反映の強さ（デフォルト0.25）

# 共通
NEXT_PUBLIC_APP_URL         # アプリのベースURL

# オプション（Observability）
LANGCHAIN_TRACING_V2        # "true"で有効化
LANGSMITH_PROJECT
```

## 指示ファイルの同期

`AGENTS.md` と `CLAUDE.md`、`.agents/skills` と `.claude/skills` は同じ内容の別実体。片方を変更したら、もう一方も同じ内容に揃える。

クローン後に `git config core.hooksPath .githooks` を実行する。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
