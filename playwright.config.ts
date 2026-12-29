import { defineConfig } from "@playwright/test"

const baseURL = "http://127.0.0.1:3100"

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: true,
  // 1つのローカルDBを共有する。各テストの先頭で初期化する。
  workers: 1,
  webServer: {
    command: "node_modules/.bin/tsx scripts/local/index.ts start",
    url: `${baseURL}/auth/login`,
    timeout: 120_000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
  },
  use: {
    baseURL,
    locale: "ja-JP",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // 同梱のChromiumしか使えない環境では、その場所をCHROMIUM_PATHで渡す。
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "mobile", use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
  ],
})
