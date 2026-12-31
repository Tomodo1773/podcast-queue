# PodQueue

## 言語設定

常に日本語で回答してください。

## 完了条件

コードを変えたら、次がそろうまで完了にしない。動きを変えない整理でも同じ。

1. 起動して自分で操作し、依頼どおりに動くのを確かめた。
2. 同じ操作をなぞるテストがあり、処理を壊すと落ちる。画面はブラウザから、それ以外は届くイベントや呼び出しから始めて、表示・保存・送信の結果まで見る。
3. 失敗したとき、利用者に失敗だと分かる。「無い」と「調べられなかった」を混ぜない。
4. 外部サービスの呼び方と設定値は、記憶でなく、公式の資料か本物の応答で確かめた。
5. `sfw pnpm verify` が通った。
6. この会話を見ていない別のAIが、依頼と差分を見比べた。

そろわない条件、人の手が要る作業、本物でまだ試していないことは、PRと最後の返信に書く。

### このリポジトリでは

- 起動: `pnpm run dev:local`（http://127.0.0.1:3100）
- テストの手本: 画面は `e2e/podcasts.spec.ts`（失敗の試し方もここ）、LINEと定期実行は `scripts/local/scenarios.ts`。`vi.mock("@/…")` で自分のコードを差し替えた古いテストは手本にしない。
- 見直しの観点: `lean-code-review` スキル。手元に無ければ、repo-standardsの `skills/lean-code-review/SKILL.md` を読む。
- マージしても本番に入らないもの: `scripts/*.sql`（Supabaseへ手で流す）、Vercelの環境変数
- 本番はUTCで動く。日付は日本時間に直してから数える。
- 検査や検証環境のしくみを変えるときは、先に `docs/adr/0003-offline-verification.md` と、repo-standardsの `verification.md` を読む。

## サービスレベル

少人数向けの個人開発アプリだが、ポートフォリオとして第三者に見せることを想定している。コードの読みやすさや設計の妥当性は意識しつつ、過度なエンジニアリングは避ける

## 実装方針

- 過度に高品質な実装は不要。
- 必要な要件をよく考え最小のコードで要件を達成することが望ましい。
- 開発者は1人。エラーハンドリングとセキュリティ対応は、完了条件の3を満たしたうえで、自分が使う上で最低限でよい
- 病的なまでの正確さよりも、常にシンプルさを優先すること。
- YAGNI、KISS、DRYを徹底せよ。
- サイクロマチック複雑度（循環的複雑度）を増大させずに済む場合を除き、後方互換性のためのシムやフォールバックパスは設けないこと。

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

## コマンド

```bash
pnpm run dev          # 開発サーバー起動
sfw pnpm install      # 依存関係インストール（Socket Firewall経由）
sfw pnpm run build        # ビルド
sfw pnpm run test         # テスト実行（vitest run）
pnpm run test:watch   # テスト監視モード
sfw pnpm run check        # formatting + linting + typecheck + knip
sfw pnpm run lint         # Biome lint（--write付き）
sfw pnpm run format       # Biome format（--write付き）
sfw pnpm run typecheck    # tsc --noEmit
sfw pnpm run knip         # 未使用コード検出

# 外部サービスを使わない検証（Dockerが必要。初回は sfw pnpm exec playwright install chromium --only-shell）
sfw pnpm run verify            # check・単体・結合・ブラウザをまとめて実行
pnpm run dev:local             # 検証用データで開発サーバーを起動（http://127.0.0.1:3100）
pnpm run reset:local           # 起動中のdev:localのデータを初期状態に戻す（scripts/*.sqlを変えたときは自動で作り直される）
sfw pnpm run build:local       # 結合・ブラウザテストの前に必要なビルド
sfw pnpm run test:integration  # 結合テスト（末尾にシナリオ名を付けると1件だけ実行）
sfw pnpm run test:e2e          # ブラウザテスト
pnpm run stop:local            # ローカルSupabaseを停止し、データも消す
```

## 技術スタック

- **フレームワーク**: Next.js 16 (App Router), React 19
- **UI**: shadcn/ui (new-york), Tailwind CSS 4, Radix UI, sonner
- **DB/認証**: Supabase (PostgreSQL + Auth)
- **AI**: Vercel AI SDK + Google Gemini
- **Linter/Formatter**: Biome（ESLint/Prettierは不使用）
- **テスト**: 単体はVitest + Testing Library + happy-dom、結合は `scripts/local/`、画面はPlaywright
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
