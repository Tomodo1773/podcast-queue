import { execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { once } from "node:events"
import { readdirSync, readFileSync, rmSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { createClient } from "@supabase/supabase-js"
import { encrypt } from "../../lib/crypto"
import { CHANNEL_ID, FAKE_ORIGIN, fakeEmbedding, startFakes } from "./fakes"

export const APP_ORIGIN = "http://127.0.0.1:3100"
export const LINE_USER_ID = "Ulocaltest"
export const LINE_SECRET = "local-line-secret"
export const CRON_SECRET = "local-cron-secret"
export const NOTION_DATABASE_ID = "local-notion-database"
export const PASSWORD = "local-password"
export const owner = { id: "00000000-0000-4000-8000-000000000001", email: "owner@example.com" }
export const other = { id: "00000000-0000-4000-8000-000000000002", email: "other@example.com" }

const ENCRYPTION_KEY = "0".repeat(64)
const SERVER_COVERAGE_DIR = "coverage/server"

function supabaseCli(...args: string[]): string {
  return execFileSync("node_modules/.bin/supabase", args, {
    encoding: "utf8",
    env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1", DO_NOT_TRACK: "1" },
    stdio: ["ignore", "pipe", "inherit"],
  })
}

type AppliedSql = { path: string; hash: string }

/**
 * scripts/*.sql の追加・変更・削除をローカルDBへ反映する。中身は検証用データだけなので、差があれば作り直す。
 * 適用済みの一覧はSupabase CLIがDB内に残す記録を使う。別のworktreeが同じDBを使ったときも食い違いに気づける。
 */
async function syncSchema() {
  const files = readdirSync("scripts")
    .filter((name) => name.endsWith(".sql"))
    .map((name) => `scripts/${name}`)
    .sort()
    .map(
      (path): AppliedSql => ({ path, hash: createHash("sha256").update(readFileSync(path)).digest("hex") })
    )
  const query = "select path, hash from supabase_migrations.seed_files"
  // CLIはAIエージェントからの実行を検出するとJSONの形を変えるため、固定する。
  const rows = JSON.parse(supabaseCli("db", "query", "--agent=no", "-o", "json", query)) as AppliedSql[]
  const applied = new Map(rows.map(({ path, hash }) => [path, hash]))
  if (applied.size === files.length && files.every(({ path, hash }) => applied.get(path) === hash)) return

  console.log("scripts/*.sql が変わったため、ローカルDBを作り直します")
  supabaseCli("db", "reset")
  await waitForSupabase()
}

/** DBを作り直すと認証とAPIのコンテナも再起動するため、両方が応答するまで待つ */
async function waitForSupabase() {
  const { url, serviceRoleKey } = localSupabase()
  const headers = { apikey: serviceRoleKey, authorization: `Bearer ${serviceRoleKey}` }
  const isReady = (path: string) =>
    fetch(url + path, { headers }).then(
      (response) => response.ok,
      () => false
    )
  const deadline = Date.now() + 30_000
  while (!(await isReady("/auth/v1/health")) || !(await isReady("/rest/v1/podcasts?limit=1"))) {
    if (Date.now() > deadline) throw new Error("Local Supabase did not become ready")
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}

async function startSupabase() {
  supabaseCli("start")
  await syncSchema()
}

/** ローカルSupabaseの接続先。検証は初期化でデータを消すため、必ずループバックであることを確かめる */
export function localSupabase() {
  const status = JSON.parse(supabaseCli("status", "-o", "json")) as Record<string, string>
  const { API_URL: url, ANON_KEY: anonKey, SERVICE_ROLE_KEY: serviceRoleKey } = status
  if (new URL(url).hostname !== "127.0.0.1") throw new Error(`Refusing non-local Supabase: ${url}`)
  return { url, anonKey, serviceRoleKey }
}

export type LocalSupabase = ReturnType<typeof localSupabase>

export const connect = ({ url }: LocalSupabase, key: string) =>
  createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

/** Next.jsへ渡す環境変数。.env.localに実値があっても上書きし、使わない連携は空にする */
function appEnv(supabase: LocalSupabase): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_SUPABASE_URL: supabase.url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: supabase.anonKey,
    SUPABASE_SERVICE_ROLE_KEY: supabase.serviceRoleKey,
    NEXT_PUBLIC_APP_URL: APP_ORIGIN,
    LINE_MESSAGING_CHANNEL_SECRET: LINE_SECRET,
    LINE_MESSAGING_CHANNEL_ACCESS_TOKEN: "local",
    GEMINI_API_KEY: "local",
    YOUTUBE_API_KEY: "local",
    CRON_SECRET,
    ENCRYPTION_KEY,
    RECOMMEND_SCORE_THRESHOLD: "0.5",
    RECOMMEND_DISLIKE_WEIGHT: "0.25",
    GOOGLE_OAUTH_CLIENT_ID: "",
    GOOGLE_OAUTH_CLIENT_SECRET: "",
    NOTION_OAUTH_CLIENT_ID: "",
    NOTION_OAUTH_CLIENT_SECRET: "",
    SPOTIFY_CLIENT_ID: "",
    SPOTIFY_CLIENT_SECRET: "",
    LANGCHAIN_TRACING_V2: "false",
  }
}

async function must<T extends { error: unknown }>(result: PromiseLike<T>): Promise<T> {
  const resolved = await result
  if (resolved.error) throw resolved.error
  return resolved
}

/** 検証用の2ユーザーを作り直す。関連行は外部キーのcascadeで消える */
export async function seed(supabase: LocalSupabase) {
  const admin = connect(supabase, supabase.serviceRoleKey)
  for (const user of [owner, other]) {
    const { error } = await admin.auth.admin.deleteUser(user.id)
    if (error && error.status !== 404) throw error
    await must(admin.auth.admin.createUser({ ...user, password: PASSWORD, email_confirm: true }))
  }

  process.env.ENCRYPTION_KEY = ENCRYPTION_KEY
  const podcast = (user: typeof owner, title: string, status: string) => ({
    user_id: user.id,
    url: `https://example.com/${encodeURIComponent(title)}`,
    title,
    description: "検証用のエピソードです。",
    platform: "other",
    status,
    watched_at: status === "watched" ? "2026-01-10T00:00:00Z" : null,
    embedding: fakeEmbedding(title),
  })
  await must(
    admin
      .from("podcasts")
      .insert([
        podcast(owner, "半導体入門", "watched"),
        podcast(owner, "登山のすすめ", "unwatched"),
        podcast(other, "他人の料理番組", "watched"),
      ])
  )
  await must(admin.from("line_user_links").insert({ user_id: owner.id, line_user_id: LINE_USER_ID }))
  await must(
    admin.from("youtube_channels").insert({
      user_id: owner.id,
      channel_id: CHANNEL_ID,
      label: "検証チャンネル",
      last_published_at: "2026-02-01T00:00:00Z",
    })
  )
  await must(
    admin.from("notion_settings").insert({
      user_id: owner.id,
      encrypted_access_token: encrypt("local-notion-token"),
      database_id: NOTION_DATABASE_ID,
    })
  )
}

export async function buildApp() {
  await startSupabase()
  // 前のビルドで取った実行記録は、新しい成果物の行と対応しない。
  rmSync(SERVER_COVERAGE_DIR, { recursive: true, force: true })
  // フォントの取得が要るため、ビルドには通信の差し替えを掛けない。
  execFileSync("node_modules/.bin/next", ["build"], { env: appEnv(localSupabase()), stdio: "inherit" })
}

/** Supabase・代替サーバー・Next.jsを起動する。devはホットリロード、startはビルド済みの成果物を使う */
export async function start(mode: "dev" | "start") {
  await startSupabase()
  const supabase = localSupabase()
  const reset = async () => {
    await syncSchema()
    await seed(supabase)
  }
  await seed(supabase)
  const fakes = await startFakes(reset)

  const app = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", mode, "--port", new URL(APP_ORIGIN).port, "--hostname", "127.0.0.1"],
    {
      env: {
        ...appEnv(supabase),
        LOCAL_FAKE_ORIGIN: FAKE_ORIGIN,
        // 結合・ブラウザテストで通った行を scripts/diff-coverage.mjs が読む。
        ...(mode === "start" && { NODE_V8_COVERAGE: SERVER_COVERAGE_DIR }),
        NODE_OPTIONS: `--import=${pathToFileURL("scripts/local/redirect-fetch.mjs").href}`,
      },
      stdio: "inherit",
    }
  )
  const stop = async () => {
    fakes.close()
    if (app.exitCode === null && app.signalCode === null) {
      app.kill()
      await once(app, "exit")
    }
  }

  const deadline = Date.now() + 60_000
  while (true) {
    if (app.exitCode !== null) {
      await stop()
      throw new Error(`Next.js exited with ${app.exitCode}. Run "pnpm build:local" first, or free port 3100.`)
    }
    const ready = await fetch(`${APP_ORIGIN}/auth/login`).then(
      (response) => response.ok,
      () => false
    )
    if (ready) return { supabase, app, stop }
    if (Date.now() > deadline) {
      await stop()
      throw new Error("Next.js did not become ready")
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}
