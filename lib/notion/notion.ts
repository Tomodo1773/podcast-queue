import { generateMarkdownContent, type PodcastData } from "@/lib/google/drive"

const MAX_URL_LENGTH = 2000

function escapeMarkdown(text: string): string {
  return text.replace(/[!-/:-@[-`{-~]/g, "\\$&")
}

function linkUrl(url: string): string {
  const label = escapeMarkdown(url)
  // Notion APIは2000文字を超えるURLを受け付けないため、文字だけ残す
  if (url.length > MAX_URL_LENGTH) return label
  return `[${label}](${url.replaceAll("(", "%28").replaceAll(")", "%29")})`
}

// 書かれたとおりの文字と改行で表示されるMarkdownに変換する（URLはリンクにする）
function plainTextToMarkdown(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .split(/(https?:\/\/[!-~]*[\w/=&#%+~-])/)
        .map((part, i) => (i % 2 === 1 ? linkUrl(part) : escapeMarkdown(part)))
        .join("")
    )
    .join("\n")
    .replace(/([^\n])\n(?=[^\n])/g, "$1\\\n")
}

export function generateNotionMarkdown(podcast: PodcastData): string {
  return (
    generateMarkdownContent({
      ...podcast,
      description: plainTextToMarkdown(podcast.description),
      // 金額やタグ風の文字が数式・Notionタグとして解釈されるのを防ぐ（エスケープ済みの文字はそのまま残す）
      summary: podcast.summary?.replace(/\\.|[$<]/g, (m) => (m.startsWith("\\") ? m : `\\${m}`)),
    })
      .replace(/^---\n[\s\S]*?\n---\n/, (frontmatter) => `\`\`\`yaml\n${frontmatter}\`\`\`\n`)
      // サムネイルの代替テキストに含まれるタイトルの記号で画像の記法が壊れるのを防ぐ
      .replace(`![${podcast.title}の`, () => `![${escapeMarkdown(podcast.title)}の`)
  )
}

const NOTION_API_URL = "https://api.notion.com/v1"
const NOTION_VERSION = "2022-06-28"

function notionHeaders(accessToken: string) {
  return {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
    "Notion-Version": NOTION_VERSION,
  }
}

export async function createNotionDatabase(accessToken: string, parentPageId: string): Promise<string> {
  const response = await fetch(`${NOTION_API_URL}/databases`, {
    method: "POST",
    headers: notionHeaders(accessToken),
    body: JSON.stringify({
      parent: { type: "page_id", page_id: parentPageId },
      title: [{ type: "text", text: { content: "PodQueue" } }],
      properties: {
        title: { title: {} },
        date: { date: {} },
        platform: { rich_text: {} },
        source: { url: {} },
        show_name: { rich_text: {} },
        tags: { multi_select: {} },
        speakers: { multi_select: {} },
      },
    }),
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Notionデータベース作成に失敗しました: ${error}`)
  }

  const result = await response.json()
  return result.id
}

export async function createNotionPage(
  accessToken: string,
  databaseId: string,
  podcast: PodcastData
): Promise<string> {
  const baseDate = podcast.watched_at ? new Date(podcast.watched_at) : new Date()
  const jstDate = baseDate
    .toLocaleDateString("ja-JP", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
    .replace(/\//g, "-")

  const properties: Record<string, unknown> = {
    title: {
      title: [{ type: "text", text: { content: podcast.title || podcast.url } }],
    },
    date: { date: { start: jstDate } },
    platform: {
      rich_text: [{ type: "text", text: { content: podcast.platform } }],
    },
    source: { url: podcast.url },
  }

  if (podcast.show_name) {
    properties.show_name = {
      rich_text: [{ type: "text", text: { content: podcast.show_name } }],
    }
  }

  if (podcast.tags && podcast.tags.length > 0) {
    properties.tags = {
      multi_select: podcast.tags.map((tag) => ({ name: tag })),
    }
  }

  if (podcast.speakers && podcast.speakers.length > 0) {
    properties.speakers = {
      multi_select: podcast.speakers.map((speaker) => ({ name: speaker })),
    }
  }

  const response = await fetch(`${NOTION_API_URL}/pages`, {
    method: "POST",
    headers: notionHeaders(accessToken),
    body: JSON.stringify({
      parent: { database_id: databaseId },
      properties,
      markdown: generateNotionMarkdown(podcast),
      markdown_version: "v2",
    }),
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Notionページ作成に失敗しました: ${error}`)
  }

  const result = await response.json()
  return result.id
}
