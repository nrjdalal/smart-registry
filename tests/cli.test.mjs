import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { runCli } from "./run-cli.mjs"

const makeFixture = (files, registry) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sr-test-"))
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, content)
  }
  if (registry) {
    fs.writeFileSync(
      path.join(dir, "registry.json"),
      JSON.stringify(registry, null, 2),
    )
  }
  return dir
}

const readItem = (dir, name) =>
  JSON.parse(
    fs.readFileSync(path.join(dir, "public", "r", `${name}.json`), "utf8"),
  )

test("builds a multi-file item with no dependencies", async () => {
  const dir = makeFixture({
    "components/ui/button.tsx": "export function Button() { return null }\n",
    "components/ui/card.tsx": "export function Card() { return null }\n",
  })
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r"])
  assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
  assert.ok(
    !stderr.includes("Cannot read properties of undefined"),
    `expected no undefined-filter crash, got: ${stderr}`,
  )
  const item = readItem(dir, "button")
  assert.equal(item.name, "button")
  assert.ok(Array.isArray(item.files) && item.files.length >= 1)
})
