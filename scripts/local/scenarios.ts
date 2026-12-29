import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { readFileSync } from "node:fs"
import { generated, patchState, readState } from "./fakes"
import {
  APP_ORIGIN,
  CRON_SECRET,
  connect,
  LINE_SECRET,
  LINE_USER_ID,
  type LocalSupabase,
  other,
  owner,
  PASSWORD,
} from "./runtime"

async function sendLine(event: Record<string, unknown>, secret = LINE_SECRET) {
  const body = JSON.stringify({ events: [{ source: { type: "user", userId: LINE_USER_ID }, ...event }] })
  const signature = createHmac("SHA256", secret).update(body).digest("base64")
  const response = await fetch(`${APP_ORIGIN}/api/line-webhook`, {
    method: "POST",
    headers: { "x-line-signature": signature },
    body,
  })
  return response.status
}

const textEvent = (text: string, replyToken: string) => ({
  type: "message",
  message: { type: "text", text },
  replyToken,
})

/** LINEで受けたURLが、メタデータ取得・AI生成を経て保存され、返信まで届く */
async function lineRegistration(supabase: LocalSupabase) {
  const admin = connect(supabase, supabase.serviceRoleKey)
  const url = "https://www.youtube.com/watch?v=chipNews0001"
  const find = () => admin.from("podcasts").select("*").eq("url", url)

  assert.equal(await sendLine(textEvent(url, "forged"), "wrong-secret"), 403)
  assert.equal((await find()).data?.length, 0, "署名が不正なら保存しない")

  assert.equal(await sendLine(textEvent(`これ聴く ${url}`, "saved")), 200)
  const { data } = await find()
  assert.equal(data?.length, 1)
  const [podcast] = data
  assert.equal(podcast.user_id, owner.id)
  assert.equal(podcast.title, "半導体の最新動向")
  assert.equal(podcast.show_name, "検証チャンネル")
  assert.equal(podcast.platform, "youtube")
  assert.equal(podcast.status, "unwatched")
  assert.deepEqual(podcast.tags, generated.tags)
  assert.deepEqual(podcast.speakers, generated.speakers)
  assert.equal(podcast.summary, generated.summary)
  assert.ok(podcast.embedding, "レコメンドに使うembeddingも保存する")

  // AIが落ちていても、URLの登録と返信は成立する。
  await patchState({ geminiDown: true })
  const second = "https://www.youtube.com/watch?v=chipNews0002"
  assert.equal(await sendLine(textEvent(second, "without-ai")), 200)
  const { data: fallback } = await admin.from("podcasts").select("title, tags, embedding").eq("url", second)
  assert.deepEqual(fallback, [{ title: "半導体工場の投資計画", tags: [], embedding: null }])

  const { line } = await readState()
  assert.deepEqual(
    line.map(({ kind, to, messages }) => [kind, to, messages[0].altText]),
    [
      ["reply", "saved", "聞きたいリストに追加しました: 半導体の最新動向"],
      ["reply", "without-ai", "聞きたいリストに追加しました: 半導体工場の投資計画"],
    ]
  )
}

/** 日次cronが新着を選んで通知し、「興味なし」が次回以降の判定に効く */
async function recommendation(supabase: LocalSupabase) {
  const admin = connect(supabase, supabase.serviceRoleKey)
  // 実際に呼ばれるパスを使い、vercel.jsonとルートの食い違いも検出する。
  const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string }[] }
  const [{ path }] = crons
  const runCron = async (secret = CRON_SECRET) => {
    const response = await fetch(APP_ORIGIN + path, { headers: { authorization: `Bearer ${secret}` } })
    return { status: response.status, body: await response.json() }
  }
  const rewind = () =>
    admin
      .from("youtube_channels")
      .update({ last_published_at: "2026-02-01T00:00:00Z" })
      .eq("user_id", owner.id)

  assert.equal((await runCron("wrong")).status, 401)
  assert.deepEqual((await readState()).line, [])

  // 半導体を視聴済みなので、料理とショート動画は選ばれない。
  assert.deepEqual(await runCron(), { status: 200, body: { success: true, notified: 2 } })
  const { line } = await readState()
  assert.equal(line.length, 1, "1通にまとめてLINEへ通知する")
  const [push] = line
  assert.equal(push.kind, "push")
  assert.equal(push.to, LINE_USER_ID)
  const card = JSON.stringify(push.messages)
  assert.match(card, /半導体の最新動向/)
  assert.match(card, /半導体工場の投資計画/)
  assert.doesNotMatch(card, /春の料理|30秒で/)

  // 同じ動画は翌日の実行で再通知しない。
  assert.equal((await runCron()).body.notified, 0)

  // 通知に載せたボタンのdataをそのまま送り返す。連打しても1件だけ残る。
  const data = /action=dislike[^"]*/.exec(card)?.[0]
  assert.ok(data, "通知に「興味なし」ボタンがある")
  for (const replyToken of ["dislike", "dislike-again"]) {
    assert.equal(await sendLine({ type: "postback", postback: { data }, replyToken }), 200)
  }
  const { data: dislikes } = await admin.from("recommendation_dislikes").select("user_id, video_id")
  assert.equal(dislikes?.length, 1)
  assert.equal(dislikes[0].user_id, owner.id)

  const score = (messages: unknown) => Number(/類似度 (-?[\d.]+)/.exec(JSON.stringify(messages))?.[1])
  assert.equal(score(push.messages), 1)
  // 視聴傾向を半導体と料理の半々にすると、負例を引いた分だけ順位が料理へ傾く。
  await admin.from("podcasts").insert({
    user_id: owner.id,
    url: "https://example.com/cooking",
    title: "料理の基本",
    status: "watched",
    embedding: JSON.stringify(Array.from({ length: 768 }, (_, i) => (i === 1 ? 1 : 0))),
  })
  await rewind()
  await runCron()
  const latest = (await readState()).line.at(-1)
  assert.equal(latest?.kind, "push")
  const titles = JSON.stringify(latest.messages).match(/春の料理|半導体の最新動向|半導体工場の投資計画/g)
  assert.equal(titles?.[0], "春の料理", "「興味なし」にした話題より先に並ぶ")
}

/** 公開されているanonキーと他人のアカウントから、利用者のデータに触れない */
async function dataIsolation(supabase: LocalSupabase) {
  const admin = connect(supabase, supabase.serviceRoleKey)
  await admin
    .from("recommendation_dislikes")
    .insert({ user_id: owner.id, video_id: "seed", embedding: JSON.stringify(Array(768).fill(0.1)) })
  await admin
    .from("google_drive_settings")
    .insert({ user_id: owner.id, encrypted_refresh_token: "seed", folder_id: "seed" })

  // PostgRESTが公開しているテーブルをすべて調べる。新しいテーブルのRLS忘れもここで落ちる。
  const spec = await fetch(`${supabase.url}/rest/v1/`, {
    headers: { apikey: supabase.serviceRoleKey, authorization: `Bearer ${supabase.serviceRoleKey}` },
  }).then((response) => response.json() as Promise<{ definitions: Record<string, unknown> }>)
  const tables = Object.keys(spec.definitions)
  assert.ok(tables.includes("podcasts"))

  const anonymous = connect(supabase, supabase.anonKey)
  const intruder = connect(supabase, supabase.anonKey)
  const mine = connect(supabase, supabase.anonKey)
  for (const [client, { email }] of [
    [intruder, other],
    [mine, owner],
  ] as const) {
    const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD })
    assert.equal(error, null)
  }

  for (const table of tables) {
    const rows = async (client: typeof admin) =>
      (await client.from(table).select("*").eq("user_id", owner.id)).data?.length ?? 0
    assert.ok(await rows(admin), `${table}: 検証用の行をこのシナリオかseedへ追加すること`)
    assert.ok(await rows(mine), `${table}: 本人が読めること`)
    assert.equal(await rows(anonymous), 0, `${table}: 未ログインで読めてしまう`)
    assert.equal(await rows(intruder), 0, `${table}: 他人が読めてしまう`)

    const before = await admin.from(table).select("*").eq("user_id", owner.id)
    await intruder.from(table).delete().eq("user_id", owner.id)
    await intruder.from(table).update({ user_id: other.id }).eq("user_id", owner.id)
    const after = await admin.from(table).select("*").eq("user_id", owner.id)
    assert.deepEqual(after.data, before.data, `${table}: 他人が変更できてしまう`)
  }

  const { error } = await intruder
    .from("podcasts")
    .insert({ user_id: owner.id, url: "https://example.com/forged" })
  assert.equal(error?.code, "42501", "他人の一覧へは追加できない")
}

/** ここへ足した関数は pnpm test:integration とCIで1件ずつ初期化して実行される */
export const scenarios: Record<string, (supabase: LocalSupabase) => Promise<void>> = {
  lineRegistration,
  recommendation,
  dataIsolation,
}
