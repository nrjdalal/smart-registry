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

test("warns and skips a registry item whose source file is missing", async () => {
  const dir = makeFixture(
    {
      "components/ui/button.tsx": "export function Button() { return null }\n",
    },
    {
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "broken",
          type: "registry:ui",
          files: [{ type: "registry:ui", path: "components/ui/missing.tsx" }],
        },
        {
          name: "good",
          type: "registry:ui",
          files: [{ type: "registry:ui", path: "components/ui/button.tsx" }],
        },
      ],
    },
  )
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r", "-r"])
  assert.equal(
    code,
    0,
    `expected exit 0 after skipping the item, got ${code}: ${stderr}`,
  )
  assert.ok(
    stderr.includes("broken"),
    `expected the skipped item named in stderr, got: ${stderr}`,
  )
  assert.ok(
    !fs.existsSync(path.join(dir, "public", "r", "broken.json")),
    "expected no output file for the skipped item",
  )
  const item = readItem(dir, "good")
  assert.equal(item.name, "good")
})

test("builds a registry item from its remaining files when one is missing", async () => {
  const dir = makeFixture(
    {
      "components/ui/button.tsx": "export function Button() { return null }\n",
    },
    {
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "pair",
          type: "registry:ui",
          files: [
            { type: "registry:ui", path: "components/ui/button.tsx" },
            { type: "registry:ui", path: "components/ui/missing.tsx" },
          ],
        },
      ],
    },
  )
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r", "-r"])
  assert.equal(
    code,
    0,
    `expected exit 0 after skipping the file, got ${code}: ${stderr}`,
  )
  assert.ok(
    stderr.includes('skipped "components/ui/missing.tsx"'),
    `expected a skip warning in stderr, got: ${stderr}`,
  )
  const item = readItem(dir, "pair")
  assert.deepEqual(
    item.files.map((file) => file.path),
    ["components/ui/button.tsx"],
  )
})

test("warns and skips an aliased import that resolves to a missing file", async () => {
  const dir = makeFixture({
    "components/ui/button.tsx":
      'import { helper } from "@/lib/helper"\nexport function Button() { return helper }\n',
  })
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r"])
  assert.equal(
    code,
    0,
    `expected exit 0 after skipping the import, got ${code}: ${stderr}`,
  )
  assert.ok(
    stderr.includes("skipped"),
    `expected a skip warning in stderr, got: ${stderr}`,
  )
  const item = readItem(dir, "button")
  assert.equal(item.name, "button")
})

test("warns and skips a relative import that resolves to a missing file", async () => {
  const dir = makeFixture({
    "components/ui/button.tsx":
      'import { helper } from "./missing"\nexport function Button() { return helper }\n',
  })
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r"])
  assert.equal(
    code,
    0,
    `expected exit 0 after skipping the import, got ${code}: ${stderr}`,
  )
  assert.ok(
    stderr.includes('skipped "./missing"'),
    `expected a skip warning in stderr, got: ${stderr}`,
  )
  const item = readItem(dir, "button")
  assert.equal(item.name, "button")
})

test("omits null fields from an item override", async () => {
  const dir = makeFixture(
    {
      "components/ui/button.tsx": "export function Button() { return null }\n",
    },
    {
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "button",
          type: "registry:ui",
          description: null,
          files: [{ type: "registry:ui", path: "components/ui/button.tsx" }],
        },
      ],
    },
  )
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r", "-r"])
  assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
  const item = readItem(dir, "button")
  assert.ok(
    !("description" in item),
    `expected the null field omitted, got: ${JSON.stringify(item)}`,
  )
})

test("builds a short registry.json with no schema warning", async () => {
  const dir = makeFixture(
    {
      "components/ui/button.tsx": "export function Button() { return null }\n",
    },
    {
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "button",
          files: [{ path: "components/ui/button.tsx" }],
        },
      ],
    },
  )
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r", "-r"])
  assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
  assert.ok(
    !stderr.includes("must have required property"),
    `expected no schema warning for a short registry.json, got: ${stderr}`,
  )
  const item = readItem(dir, "button")
  assert.ok(Array.isArray(item.files) && item.files.length >= 1)
  assert.ok(
    item.files.every((file) => typeof file.content === "string"),
    `expected each file filled in with content, got: ${JSON.stringify(item.files)}`,
  )
})

test("warns on a legacy item type without failing", async () => {
  const dir = makeFixture(
    {
      "components/ui/button.tsx": "export function Button() { return null }\n",
    },
    {
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "legacy",
          type: "registry:example",
          files: [{ type: "registry:ui", path: "components/ui/button.tsx" }],
        },
      ],
    },
  )
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r", "-r"])
  assert.equal(code, 0, `expected exit 0 on a warning, got ${code}: ${stderr}`)
  assert.ok(
    stderr.includes("must be equal to one of the allowed values"),
    `expected a schema warning in stderr, got: ${stderr}`,
  )
  assert.ok(
    stderr.includes("legacy"),
    `expected the item named in the warning, got: ${stderr}`,
  )
})
