import { AxeBuilder } from "@axe-core/playwright"
import { expect, type Page, test } from "@playwright/test"
import { readState, resetLocal } from "../scripts/local/fakes"
import { NOTION_DATABASE_ID, owner, PASSWORD } from "../scripts/local/runtime"

async function checkPage(page: Page, state: string) {
  const { violations } = await new AxeBuilder({ page })
    // 配色はブランドカラーごと見直す判断になるため、ここでは合否にしない（ADR 0003）。
    .disableRules(["color-contrast"])
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze()
  const summary = violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))
  expect.soft(summary, state).toEqual([])
  const fits = await page.locator("html").evaluate((html) => html.scrollWidth <= html.clientWidth)
  expect.soft(fits, `${state}: 横にはみ出している`).toBe(true)
  await page.screenshot({ path: test.info().outputPath(`${state}.png`), fullPage: true })
}

test("URLから追加して視聴済みにした状態が、再読み込み後も残る", async ({ page, baseURL }) => {
  await resetLocal()
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.context().route("**/*", async (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === "127.0.0.1") return route.continue()
    if (url.hostname === "i.ytimg.com") return route.fulfill({ path: "public/samples/podcast-1.png" })
    errors.push(url.href)
    return route.abort()
  })

  // 未ログインで開くとログインへ送られ、ログイン後に自分の一覧だけが見える。
  await page.goto("/podcasts")
  await expect(page).toHaveURL(`${baseURL}/auth/login`)
  await checkPage(page, "login")
  await page.getByLabel("メールアドレス").fill(owner.email)
  await page.getByLabel("パスワード").fill(PASSWORD)
  await page.getByRole("button", { name: "ログイン", exact: true }).click()
  await expect(page.getByRole("heading", { name: "登山のすすめ" })).toBeVisible()
  await page.getByRole("button", { name: "すべて (2)" }).click()
  await expect(page.getByRole("heading", { name: "半導体入門" })).toBeVisible()
  await expect(page.getByText("他人の料理番組")).toHaveCount(0)
  await checkPage(page, "list")

  await page.getByRole("button", { name: "Podcastを追加" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("URL *").fill("https://www.youtube.com/watch?v=chipNews0001")
  await dialog.getByRole("button", { name: "メタデータ取得" }).click()
  await expect(dialog.getByLabel("タイトル")).toHaveValue("半導体の最新動向")
  await checkPage(page, "add")
  await dialog.getByRole("button", { name: "追加", exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const added = page.getByRole("heading", { name: "半導体の最新動向" })
  await expect(added).toBeVisible()
  await expect(page.getByText("タグ・出演者の生成が完了しました")).toBeVisible()

  const card = page.locator('[data-slot="card"]').filter({ has: added })
  await card.getByRole("button", { name: "メニューを開く" }).click()
  await page.getByRole("menuitem", { name: "視聴済みにする" }).click()
  await expect(page.getByRole("button", { name: "視聴済み (2)" })).toBeVisible()
  await expect.poll(async () => (await readState()).notion.length).toBe(1)

  await page.reload()
  await page.getByRole("button", { name: "視聴済み (2)" }).click()
  await expect(added).toBeVisible()
  await checkPage(page, "watched")

  const { notion, blocked } = await readState()
  expect(notion[0].parent.database_id).toBe(NOTION_DATABASE_ID)
  expect(notion[0].markdown).toContain("半導体の最新動向")
  expect(blocked).toEqual([])
  expect(errors).toEqual([])
})
