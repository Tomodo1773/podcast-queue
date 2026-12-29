// 作業中のファイルに触れず、純粋関数のコピーへ既知の誤りを1件ずつ入れ、テストが気づくか確かめる。
// 実行環境や構文のエラーでテストが落ちた場合は、検出成功に数えない。
import { spawnSync } from "node:child_process"
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const mutations = [
  ["lib/recommendation/select.ts", ".getTime() > threshold", ".getTime() >= threshold"],
  ["lib/recommendation/select.ts", "candidate.score >= threshold", "candidate.score > threshold"],
  ["lib/recommendation/select.ts", "b.score - a.score", "a.score - b.score"],
  ["lib/recommendation/profile.ts", "value - gamma * penalty[i]", "value + gamma * penalty[i]"],
  ["lib/recommendation/profile.ts", "const penalty = normalize(negative)", "const penalty = negative"],
  ["lib/podcast-filters.ts", 'p.status !== "watched")', 'p.status === "unwatched")'],
  ["lib/podcast-filters.ts", "result = moveWatchingToTop(result)", "result = [...result]"],
  ["lib/line/postback.ts", "!== DISLIKE_ACTION", "=== DISLIKE_ACTION"],
]

const tests = [
  "lib/recommendation/__tests__",
  "lib/line/__tests__/postback.test.ts",
  "lib/__tests__/podcast-filters.test.ts",
  "lib/__tests__/properties.test.ts",
]

const dir = mkdtempSync(resolve(".mutation-"))

function runTests() {
  const output = join(dir, "results.json")
  rmSync(output, { force: true })
  const result = spawnSync(
    process.execPath,
    [
      resolve("node_modules/vitest/vitest.mjs"),
      "run",
      "--environment=node",
      "--reporter=json",
      `--outputFile=${output}`,
      ...tests,
    ],
    { cwd: dir, encoding: "utf8", timeout: 60_000 }
  )
  if (result.error) throw result.error
  const report = JSON.parse(readFileSync(output, "utf8"))
  if (report.testResults.some((suite) => !suite.assertionResults.length)) {
    throw new Error(`テストを読み込めませんでした\n${result.stderr}\n${result.stdout}`)
  }
  return report
}

try {
  cpSync("lib", join(dir, "lib"), { recursive: true })
  for (const file of ["vitest.config.ts", "vitest.setup.ts", "tsconfig.json"]) cpSync(file, join(dir, file))
  // 除外設定が一時ディレクトリ自身に当たらないようにする。
  const config = join(dir, "vitest.config.ts")
  writeFileSync(config, readFileSync(config, "utf8").replace('"**/.mutation-*/**", ', ""))

  const baseline = runTests()
  if (!baseline.success) throw new Error("変異を入れる前のテストが失敗しています")

  for (const [name, before, after] of mutations) {
    const file = join(dir, name)
    const source = readFileSync(file, "utf8")
    if (source.split(before).length !== 2) throw new Error(`変異の対象を更新してください: ${name} ${before}`)
    writeFileSync(file, source.replace(before, after))
    const report = runTests()
    writeFileSync(file, source)
    const failure = report.testResults
      .flatMap((suite) => suite.assertionResults)
      .find(
        ({ status, failureMessages }) =>
          status === "failed" &&
          failureMessages.some((message) => /AssertionError|Property failed/.test(message))
      )
    if (!failure) throw new Error(`見逃し ${name}: ${before} -> ${after}`)
    console.log(`検出 ${name}: ${before} -> ${after}（${failure.fullName}）`)
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
