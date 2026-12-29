// Next.jsのサーバープロセスへ --import で読み込ませ、外部へのfetchをすべて代替サーバーへ送る。
// アプリ本体にテスト用の分岐を置かないための仕組みで、本番のコードからは参照しない。
const fakeOrigin = process.env.LOCAL_FAKE_ORIGIN
if (!fakeOrigin) throw new Error("LOCAL_FAKE_ORIGIN is not set")

const realFetch = globalThis.fetch

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  if (new URL(request.url).hostname === "127.0.0.1") return realFetch(input, init)

  const headers = new Headers(request.headers)
  headers.set("x-original-url", request.url)
  return realFetch(fakeOrigin, {
    method: "POST",
    headers,
    body: await request.arrayBuffer(),
    signal: request.signal,
  })
}
