import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs"
import { SourceMap } from "node:module"
import { dirname, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const SOURCES = ["app", "hooks", "lib"]
const git = (...args) => execFileSync("git", ["-c", "core.quotePath=false", ...args], { encoding: "utf8" })

/** mainが先に進んでいても、自分の変更だけを数える */
function mergeBase() {
  try {
    return git("merge-base", "HEAD", "origin/main").trim()
  } catch {
    console.warn("origin/main が無いため、変更行カバレッジを省略します。")
    process.exit(0)
  }
}

const base = process.argv[2] ?? mergeBase()
const diff = execFileSync(
  "git",
  ["-c", "core.quotePath=false", "diff", "--no-color", "--no-prefix", "--unified=0", base, "--", ...SOURCES],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
)

// LCOVのDAにある実行可能行だけを数える。コメント・型・削除行は分母に含めない。
const files = new Map()
let hits
for (const line of readFileSync("coverage/lcov.info", "utf8").split(/\r?\n/)) {
  if (line.startsWith("SF:")) {
    hits = new Map()
    files.set(relative(".", line.slice(3)).replaceAll("\\", "/"), hits)
  } else if (line.startsWith("DA:")) {
    const [number, count] = line.slice(3).split(",")
    hits.set(Number(number), Number(count))
  }
}
if (!files.size) throw new Error("LCOVにファイルがありません。test:coverage を実行してください。")

/** 位置ごとの実行回数。V8の範囲は外側から順に並ぶので、上書きすると最も内側の値が残る */
function countOffsets(length, functions) {
  const counts = new Int32Array(length)
  const ranges = functions.flatMap(({ ranges }) => ranges)
  ranges.sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset)
  for (const { startOffset, endOffset, count } of ranges) counts.fill(count, startOffset, endOffset)
  return counts
}

/** Next.jsのサーバーが実行した位置を、ソースマップで元の行へ戻して加算する */
function addServerHits({ url, functions }) {
  if (!url.startsWith("file:")) return
  const path = fileURLToPath(url)
  if (!path.includes("/.next/server/") || !existsSync(`${path}.map`)) return
  const source = readFileSync(path, "utf8")
  const map = new SourceMap(JSON.parse(readFileSync(`${path}.map`, "utf8")))
  const counts = countOffsets(source.length, functions)

  let offset = 0
  for (const [lineIndex, line] of source.split("\n").entries()) {
    let segment
    for (let column = 0; column < line.length; column++) {
      const entry = map.findEntry(lineIndex, column)
      const start = `${entry.generatedLine}:${entry.generatedColumn}`
      if (start === segment) continue
      segment = start
      if (!entry.originalSource || !counts[offset + column]) continue
      const lines = files.get(relative(".", resolve(dirname(path), entry.originalSource)))
      const number = entry.originalLine + 1
      if (lines?.has(number)) lines.set(number, lines.get(number) + 1)
    }
    offset += line.length + 1
  }
}

const serverDir = "coverage/server"
const dumps = existsSync(serverDir) ? readdirSync(serverDir) : []
for (const name of dumps) {
  JSON.parse(readFileSync(`${serverDir}/${name}`, "utf8")).result.forEach(addServerHits)
}

let file
let total = 0
const missed = []
for (const line of diff.split("\n")) {
  if (line.startsWith("diff --git ")) file = undefined
  // 追加されたソース行自体が「+++ 」で始まる場合もあるので、最初のヘッダーだけ読む。
  if (file === undefined && line.startsWith("+++ ")) file = line.slice(4).trimEnd()
  const hunk = /^@@ -[\d,]+ \+(\d+)(?:,(\d+))? @@/.exec(line)
  if (!hunk || !files.has(file)) continue
  const start = Number(hunk[1])
  const end = start + Number(hunk[2] ?? 1)
  for (let n = start; n < end; n++) {
    const count = files.get(file).get(n)
    if (count === undefined) continue
    total++
    if (count === 0) missed.push(`${file}:${n}`)
  }
}

// git add していない新しいファイルは差分に出ないので、全行を変更行として数える。
for (const path of git("ls-files", "--others", "--exclude-standard", "--", ...SOURCES).split("\n")) {
  for (const [number, count] of files.get(path) ?? []) {
    total++
    if (count === 0) missed.push(`${path}:${number}`)
  }
}

const covered = total - missed.length
const score = total
  ? `${((100 * covered) / total).toFixed(1)}%（${covered}/${total}行）`
  : "計測対象の変更行なし"
const report = [
  `差分行カバレッジ　${score}　目安80%（${dumps.length ? "単体テストと、結合・ブラウザテストのサーバー側" : "単体テストのみ"}）`,
]
if (missed.length) report.push("未実行行（先頭30件）", ...missed.slice(0, 30))
const message = report.join("\n")
console.log(message)
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, message.replaceAll("\n", "  \n") + "\n")
}
if (covered < 0.8 * total) {
  console.warn("::warning::差分行カバレッジが80%未満です。上の未実行行を確認してください。")
}
