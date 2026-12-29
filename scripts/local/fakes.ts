import { createServer } from "node:http"
import { json, text } from "node:stream/consumers"

/**
 * 外部サービスの代替応答。未登録の通信は599を返して記録し、
 * アプリ側が例外を捕捉していても検査が気づけるようにする。
 */

export const FAKE_PORT = 3199
export const FAKE_ORIGIN = `http://127.0.0.1:${FAKE_PORT}`

type LineCall = { kind: "reply" | "push"; to: string; messages: { type: string; [key: string]: unknown }[] }
type NotionPage = { parent: { database_id: string }; markdown: string; [key: string]: unknown }

export type FakeState = {
  line: LineCall[]
  notion: NotionPage[]
  blocked: string[]
  geminiDown: boolean
}

const initialState = (): FakeState => ({ line: [], notion: [], blocked: [], geminiDown: false })

// 興味の向きを制御できるように、話題ごとに直交するembeddingを返す。
const topics = ["半導体", "料理", "登山"]

export function fakeEmbedding(input: string): number[] {
  const topic = topics.findIndex((word) => input.includes(word))
  return Array.from({ length: 768 }, (_, i) => (i === (topic === -1 ? topics.length : topic) ? 1 : 0))
}

type Video = { title: string; description: string; publishedAt: string; duration: string }

export const CHANNEL_ID = "UClocaltestchannel000000"

export const videos: Record<string, Video> = {
  chipNews0001: {
    title: "半導体の最新動向",
    description: "GPUとメモリの需給を解説します。",
    publishedAt: "2026-02-03T00:00:00Z",
    duration: "PT20M",
  },
  chipNews0002: {
    title: "半導体工場の投資計画",
    description: "国内工場の設備投資を追います。",
    publishedAt: "2026-02-02T00:00:00Z",
    duration: "PT15M",
  },
  cooking00001: {
    title: "春の料理",
    description: "旬の野菜を使います。",
    publishedAt: "2026-02-02T00:00:00Z",
    duration: "PT10M",
  },
  chipShort001: {
    title: "半導体を30秒で",
    description: "ショート動画です。",
    publishedAt: "2026-02-04T00:00:00Z",
    duration: "PT30S",
  },
}

function snippet({ title, description, publishedAt }: Video, videoId: string) {
  return {
    title,
    description,
    publishedAt,
    channelTitle: "検証チャンネル",
    thumbnails: { high: { url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` } },
  }
}

export const generated = {
  tags: ["半導体", "投資", "GPU", "メモリ", "設備投資", "日本"],
  speakers: ["山田太郎"],
  summary: "### 需要は伸び続ける\n\n- GPUの供給が追いつかない",
}

type Embed = { content: { parts: { text: string }[] } }

function gemini(path: string, body: unknown) {
  const values = (request: Embed) => ({ values: fakeEmbedding(request.content.parts[0].text) })
  if (path.endsWith(":embedContent")) return { embedding: values(body as Embed) }
  if (path.endsWith(":batchEmbedContents")) {
    return { embeddings: (body as { requests: Embed[] }).requests.map(values) }
  }
  if (!path.endsWith(":generateContent")) return undefined

  const { generationConfig, contents } = body as {
    generationConfig?: { responseMimeType?: string }
    contents: { parts: { fileData?: { fileUri: string } }[] }[]
  }
  const { summary, ...metadata } = generated
  const wantsJson = generationConfig?.responseMimeType === "application/json"
  // 要約は動画そのものを渡したときだけ返す。
  const video = contents[0].parts.find(({ fileData }) => fileData)?.fileData?.fileUri
  if (!wantsJson && !video?.startsWith("https://www.youtube.com/watch?v=")) return undefined
  const answer = wantsJson ? JSON.stringify(metadata) : summary
  return {
    candidates: [{ content: { role: "model", parts: [{ text: answer }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
  }
}

/** 登録済みの通信にだけ応答する。undefinedは未登録を表す */
function respond(state: FakeState, url: URL, body: unknown): unknown {
  const query = url.searchParams
  switch (url.origin + url.pathname) {
    case "https://api.line.me/v2/bot/chat/loading/start":
      return {}
    case "https://api.line.me/v2/bot/message/reply": {
      const { replyToken, messages } = body as { replyToken: string; messages: LineCall["messages"] }
      state.line.push({ kind: "reply", to: replyToken, messages })
      return {}
    }
    case "https://api.line.me/v2/bot/message/push": {
      const { to, messages } = body as { to: string; messages: LineCall["messages"] }
      state.line.push({ kind: "push", to, messages })
      return {}
    }
    case "https://api.notion.com/v1/pages": {
      state.notion.push(body as NotionPage)
      return { id: `notion-page-${state.notion.length}` }
    }
    case "https://www.googleapis.com/youtube/v3/playlistItems":
      if (query.get("playlistId") !== CHANNEL_ID.replace(/^UC/, "UU")) return undefined
      return {
        items: Object.entries(videos).map(([videoId, video]) => ({
          snippet: snippet(video, videoId),
          contentDetails: { videoId, videoPublishedAt: video.publishedAt },
        })),
      }
    case "https://www.googleapis.com/youtube/v3/videos":
      return {
        items: (query.get("id") ?? "")
          .split(",")
          .filter((id) => videos[id])
          .map((id) => ({
            id,
            snippet: snippet(videos[id], id),
            contentDetails: { duration: videos[id].duration },
          })),
      }
  }
  if (url.hostname === "generativelanguage.googleapis.com") return gemini(url.pathname, body)
  return undefined
}

/** 代替サーバーを起動する。/state と /reset は検査側からの確認・初期化に使う */
export async function startFakes(reset: () => Promise<void>) {
  let state = initialState()

  const server = createServer(async (request, response) => {
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" })
      response.end(JSON.stringify(value))
    }
    try {
      const original = request.headers["x-original-url"]
      if (typeof original === "string") {
        const url = new URL(original)
        const raw = await text(request)
        if (state.geminiDown && url.hostname === "generativelanguage.googleapis.com") {
          // 400は再試行の対象外なので、待ち時間なしで失敗時の経路に入る。
          return send(400, { error: { code: 400, message: "Gemini is down", status: "FAILED" } })
        }
        const result = respond(state, url, raw ? JSON.parse(raw) : undefined)
        if (result !== undefined) return send(200, result)
        // クエリにはAPIキーが入りうるため記録しない。
        state.blocked.push(url.origin + url.pathname)
        return send(599, { error: "Unregistered external request" })
      }
      // ブラウザの単純リクエストで初期化されないように、独自ヘッダーを必須にする。
      if (request.headers["x-local-test"] !== "1") return send(403, {})
      if (request.method === "GET" && request.url === "/state") return send(200, state)
      if (request.method === "POST" && request.url === "/state") {
        Object.assign(state, await json(request))
        return send(200, state)
      }
      if (request.method === "POST" && request.url === "/reset") {
        state = initialState()
        await reset()
        return send(200, state)
      }
      return send(404, {})
    } catch (error) {
      console.error(error)
      return send(500, { error: "Fake server failed. See its log." })
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(FAKE_PORT, "127.0.0.1", resolve)
  })
  return server
}

async function control<T>(path: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(FAKE_ORIGIN + path, {
    method,
    headers: { "x-local-test": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
  return response.json() as Promise<T>
}

export const readState = () => control<FakeState>("/state", "GET")
export const patchState = (patch: Partial<FakeState>) => control<FakeState>("/state", "POST", patch)
export const resetLocal = () => control<FakeState>("/reset", "POST")
