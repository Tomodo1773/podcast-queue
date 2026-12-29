import * as fc from "fast-check"
import { afterEach, expect, it, vi } from "vitest"
import { decrypt, encrypt } from "@/lib/crypto"
import { buildDislikePostbackData, parseDislikePostbackData } from "@/lib/line/postback"
import { applyFilterAndSort } from "@/lib/podcast-filters"
import { buildProfile } from "@/lib/recommendation/profile"
import { latestPublishedAt, pickRecommendations, selectNewVideos } from "@/lib/recommendation/select"
import type { Podcast } from "@/lib/types"
import { getPriorityOrder } from "@/lib/utils"

// 失敗したときはfast-checkが入力とseedを表示する。fc.assertの第2引数へ渡すと再現できる。

afterEach(() => vi.unstubAllEnvs())

it("一覧の並び替えは、条件に合うものを失わず視聴中を先頭に置く", async () => {
  const podcast = fc.record({
    id: fc.uuid(),
    status: fc.constantFrom("unwatched", "watching", "watched"),
    priority: fc.constantFrom("high", "medium", "low"),
  }) as fc.Arbitrary<Podcast>

  await fc.assert(
    fc.property(
      fc.uniqueArray(podcast, { selector: ({ id }) => id }),
      fc.constantFrom("all", "watched", "unwatched"),
      fc.constantFrom("all", "high", "medium", "low"),
      (podcasts, filter, priority) => {
        const result = applyFilterAndSort(podcasts, filter, priority, "priority")
        const expected = podcasts.filter(
          (p) =>
            (filter === "all" || (p.status === "watched") === (filter === "watched")) &&
            (priority === "all" || p.priority === priority)
        )
        expect(new Set(result)).toEqual(new Set(expected))
        expect(result).toHaveLength(expected.length)

        const rank = (p: Podcast) => (p.status === "watching" ? 0 : 10) + getPriorityOrder(p.priority)
        expect(result.map(rank)).toEqual(result.map(rank).sort((a, b) => a - b))
      }
    )
  )
})

it("レコメンドは閾値以上の上位だけを選び、同じ動画を再判定しない", async () => {
  // 刻みを粗くして、スコアと閾値がちょうど等しい場合も頻繁に通す。
  const score = fc.integer({ min: -10, max: 10 }).map((n) => n / 10)
  const video = fc.record({
    score,
    publishedAt: fc
      .date({ min: new Date("2020-01-01"), max: new Date("2030-01-01"), noInvalidDate: true })
      .map((date) => date.toISOString()),
  })
  await fc.assert(
    fc.property(fc.array(video), score, (videos, threshold) => {
      const picks = pickRecommendations(videos, threshold, 3)
      const eligible = videos.filter(({ score }) => score >= threshold)
      expect(picks).toHaveLength(Math.min(3, eligible.length))
      const lowest = Math.min(...picks.map(({ score }) => score))
      expect(eligible.filter(({ score }) => score > lowest).length).toBeLessThan(3)

      expect(selectNewVideos(videos, latestPublishedAt(videos))).toEqual([])
    })
  )
})

it("負例を何件集めても、プロファイルの補正はgammaを超えない", async () => {
  const vector = fc.array(fc.double({ min: -1, max: 1, noNaN: true }), { minLength: 8, maxLength: 8 })
  await fc.assert(
    fc.property(vector, vector, fc.double({ min: 0, max: 1, noNaN: true }), (positive, negative, gamma) => {
      const base = buildProfile(positive, null, gamma)
      const shifted = buildProfile(positive, negative, gamma)
      const distance = Math.hypot(...base.map((value, i) => value - shifted[i]))
      expect(distance).toBeLessThanOrEqual(gamma + 1e-9)
    })
  )
})

it("動画IDは「興味なし」ボタンを往復しても変わらない", async () => {
  await fc.assert(
    fc.property(fc.string({ minLength: 1, unit: "grapheme" }), (videoId) => {
      expect(parseDislikePostbackData(buildDislikePostbackData(videoId))).toEqual({ videoId })
    })
  )
})

it("トークンは暗号化して戻しても変わらず、改ざんすると復号できない", async () => {
  vi.stubEnv("ENCRYPTION_KEY", "ab".repeat(32))
  await fc.assert(
    fc.property(fc.string({ minLength: 1, unit: "grapheme" }), (token) => {
      const encrypted = encrypt(token)
      expect(decrypt(encrypted)).toBe(token)
      const last = encrypted.at(-1) === "0" ? "1" : "0"
      expect(() => decrypt(encrypted.slice(0, -1) + last)).toThrow()
    })
  )
})
