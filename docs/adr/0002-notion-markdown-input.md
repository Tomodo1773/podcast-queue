# ADR 0002: Notionへの出力に公式のMarkdown入力を使う

- ステータス: 採用
- 日付: 2026-12-22
- 対象コード: `lib/notion/notion.ts`

## 背景

`@tryfabric/martian` でMarkdownをNotionのブロックに変換していたが、2022年から更新がなく、
脆弱性のある `katex` と `form-data` に依存していた。依存範囲の都合で `katex` は修正版に上がらない。

## 検討した案

- **`overrides` で間接依存の版を上書きする**: 保守されていない部品への依存が残るため不採用
- **martianの派生版や別の変換ライブラリに替える**: 利用者が少なく、同じ問題を繰り返しうるため不採用
- **Notion公式のMarkdown入力を使う**: 変換用の依存が不要になるため採用

## 決定

`POST /v1/pages` の `markdown` に `markdown_version: "v2"` を付けて送る（v1は非推奨）。

- **説明文はプレーンテキストとして扱う。** 記号をエスケープし、改行を明示する。v2は改行1つだと行をつなげ、
  行内画像など解釈できない構文を400エラーにするため
- **要約はMarkdownのまま渡す。** 数式やタグと誤認される `$` と `<` だけエスケープする
- **説明文のURLは明示的にリンクにする。** Notionの自動リンクに任せると、URL直後の日本語までリンクに含まれるため
- **2000文字を超えるURLも特別扱いしない。** 以前は `children` の上限を避けるためリンクを外していたが、
  `markdown` では2000文字を超えるリンクも保存できることを実際のページで確認した
- **`Notion-Version` は `2022-06-28` のままにする。** `2025-09-03` 以降はデータベース作成のリクエスト形式が変わるため、
  必要になるまで上げない

## 結果として受け入れたこと

- 説明文中のMarkdownは書式にならず、文字どおり表示される
- 利用者が出力先のデータベースに2つ目のデータソースを追加すると、ページ作成が失敗する（以前からの制約）。
  対応が必要になったら `Notion-Version` を上げ、`data_source_id` を指定する

## 参考

- [Working with markdown content](https://developers.notion.com/guides/data-apis/working-with-markdown-content)
- [Notion-flavored Markdown](https://developers.notion.com/guides/data-apis/notion-flavored-markdown)
