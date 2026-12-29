import { afterEach, vi } from "vitest"

// fetchの失敗をアプリ側が捕捉して成功扱いにしたときも、モック漏れとして検出する。
// URLに含まれるAPIキーなどは記録しない。
const unexpected: string[] = []
vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
  const { origin } = new URL(input instanceof Request ? input.url : String(input), "http://localhost")
  unexpected.push(origin)
  throw new Error(`Unmocked fetch to ${origin}`)
})

afterEach(() => {
  if (unexpected.length) throw new Error(`Mock all outbound fetch calls: ${unexpected.splice(0).join(", ")}`)
})
