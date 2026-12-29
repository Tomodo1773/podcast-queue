import path from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    environment: "happy-dom",
    exclude: ["**/node_modules/**", "**/.next/**", "**/.mutation-*/**", "e2e/**"],
    setupFiles: ["./vitest.setup.ts"],
    coverage: {
      provider: "v8",
      // 画面（.tsx）はブラウザテストで確かめるため、ここでは計測しない。
      include: ["app/**/*.ts", "hooks/**/*.ts", "lib/**/*.ts"],
      exclude: ["**/*.test.ts"],
      reporter: ["text", "json-summary", "html", "lcovonly"],
      // 導入時の実測（行35%）から大きく後退したことに気づくための下限。引き上げは目的にしない。
      thresholds: { lines: 30, statements: 30, functions: 40, branches: 25 },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
    },
  },
})
