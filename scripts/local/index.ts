import assert from "node:assert/strict"
import { once } from "node:events"
import { readState, resetLocal } from "./fakes"
import { APP_ORIGIN, buildApp, owner, PASSWORD, start } from "./runtime"
import { scenarios } from "./scenarios"

async function serve(mode: "dev" | "start") {
  const { app, stop } = await start(mode)
  console.log(`${APP_ORIGIN}/podcasts  ${owner.email} / ${PASSWORD}`)
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void stop())
  await once(app, "exit")
  process.exit()
}

async function test(names: string[]) {
  const { supabase, stop } = await start("start")
  try {
    for (const name of names) {
      const scenario = scenarios[name]
      if (!scenario) throw new Error(`Unknown scenario: ${name}. Use ${Object.keys(scenarios).join(", ")}`)
      await resetLocal()
      await scenario(supabase)
      assert.deepEqual((await readState()).blocked, [], "未登録の外部通信がある")
      console.log(`PASS ${name}`)
    }
  } finally {
    await stop()
  }
}

async function main([command, ...args]: string[]) {
  if (command === "dev" || command === "start") await serve(command)
  else if (command === "build") await buildApp()
  else if (command === "reset") await resetLocal()
  else if (command === "test") await test(args.length ? args : Object.keys(scenarios))
  else throw new Error("Expected dev, start, build, reset or test")
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
