import { describe, expect, it } from "vitest"
import type { PodcastData } from "@/lib/google/drive"
import { generateNotionMarkdown } from "../notion"

const podcast: PodcastData = {
  title: "テストタイトル",
  url: "https://example.com/watch",
  description: "説明文",
  platform: "youtube",
}

describe("generateNotionMarkdown", () => {
  it("フロントマターを先頭のyamlコードブロックにする", () => {
    const result = generateNotionMarkdown(podcast)

    expect(result).toMatch(/^```yaml\n---\ntitle: テストタイトル\n[\s\S]*?\n---\n```\n\n## 説明\n説明文\n/)
  })

  it("説明文の改行と段落を維持する", () => {
    const result = generateNotionMarkdown({ ...podcast, description: "1行目\r\n2行目\n3行目\n\n次の段落" })

    expect(result).toContain("1行目\\\n2行目\\\n3行目\n\n次の段落\n")
  })

  it("説明文の記号を書式として解釈させない", () => {
    const result = generateNotionMarkdown({ ...podcast, description: "# $5と$10 <b>\n---\n- a_b" })

    expect(result).toContain("\\# \\$5と\\$10 \\<b\\>\\\n\\-\\-\\-\\\n\\- a\\_b\n")
  })

  it("説明文のURLをリンクにし、2000文字を超えるURLは文字だけ残す", () => {
    const longUrl = `https://example.com/${"a".repeat(2000)}`
    const result = generateNotionMarkdown({
      ...podcast,
      description: `詳細（https://example.com/a_(b)?c=1&d=2）はこちら\n${longUrl}`,
    })

    expect(result).toContain("](https://example.com/a_%28b%29?c=1&d=2)）はこちら")
    expect(result).not.toContain(`](${longUrl})`)
    expect(result).toContain("a".repeat(2000))
  })

  it("要約の見出しと入れ子リストを維持し、数式やタグと誤認される記号だけエスケープする", () => {
    const result = generateNotionMarkdown({
      ...podcast,
      summary: "### 見出し\n\n- **売上**は$5から$10\n  - 子<x>",
    })

    expect(result).toContain("### 見出し\n\n- **売上**は\\$5から\\$10\n  - 子\\<x>")
  })

  it("要約でエスケープ済みの記号を二重にエスケープしない", () => {
    const result = generateNotionMarkdown({ ...podcast, summary: "\\$5と$10、\\*注" })

    expect(result).toContain("\\$5と\\$10、\\*注")
  })

  it("サムネイルの代替テキストに含まれるタイトルの記号をエスケープする", () => {
    const result = generateNotionMarkdown({
      ...podcast,
      title: "前編]$1",
      thumbnail_url: "https://example.com/a.jpg",
    })

    expect(result).toContain("title: 前編]$1\n")
    expect(result).toContain("![前編\\]\\$1のサムネイル](https://example.com/a.jpg)")
  })
})
