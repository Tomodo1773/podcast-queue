import path from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    environment: "happy-dom",
    exclude: ["**/node_modules/**", "**/.next/**", "e2e/**"],
    setupFiles: ["./vitest.setup.ts"],
    coverage: {
      provider: "v8",
      // 画面（.tsx）はブラウザテストで確かめるため、ここでは計測しない。
      include: ["app/**/*.ts", "hooks/**/*.ts", "lib/**/*.ts"],
      exclude: ["**/*.test.ts"],
      reporter: ["text", "json-summary", "html", "lcovonly"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
    },
  },
})
