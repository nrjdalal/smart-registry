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

test("keeps a declared target and the import that follows it", async () => {
  const dir = makeFixture(
    {
      "web/tsconfig.json": JSON.stringify({
        compilerOptions: { paths: { "generated/*": ["../.generated/*"] } },
      }),
      "web/lib/a.ts":
        'import metrics from "generated/m.json"\nexport const a = metrics\n',
      ".generated/m.json": '{"w":1}\n',
    },
    undefined,
  )
  const web = path.join(dir, "web")
  fs.writeFileSync(
    path.join(web, "registry.json"),
    JSON.stringify({
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "a",
          type: "registry:lib",
          files: [
            { path: "lib/a.ts", type: "registry:lib" },
            {
              path: "../.generated/m.json",
              type: "registry:file",
              target: "lib/m.json",
            },
          ],
        },
      ],
    }),
  )
  const { code, stderr } = await runCli(["-c", web, "-o", "public/r", "-r"])
  assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
  const item = readItem(web, "a")
  const json = item.files.find((file) => file.path.endsWith("m.json"))
  assert.equal(json?.target, "lib/m.json", JSON.stringify(item.files))
  const source = item.files.find((file) => file.path === "lib/a.ts")
  assert.ok(
    source.content.includes('"@/lib/m.json"'),
    `expected the import to follow the target, got: ${source.content}`,
  )
})

test("keeps the inferred import when a declared target is not a plain path", async () => {
  const dir = makeFixture({
    "web/tsconfig.json": JSON.stringify({
      compilerOptions: { paths: { "generated/*": ["../.generated/*"] } },
    }),
    "web/lib/a.ts":
      'import metrics from "generated/m.json"\nexport const a = metrics\n',
    ".generated/m.json": '{"w":1}\n',
  })
  const web = path.join(dir, "web")
  fs.writeFileSync(
    path.join(web, "registry.json"),
    JSON.stringify({
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "a",
          type: "registry:lib",
          files: [
            { path: "lib/a.ts", type: "registry:lib" },
            {
              path: "../.generated/m.json",
              type: "registry:file",
              target: "~/m.json",
            },
          ],
        },
      ],
    }),
  )
  const { code, stderr } = await runCli(["-c", web, "-o", "public/r", "-r"])
  assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
  const item = readItem(web, "a")
  const json = item.files.find((file) => file.path.endsWith("m.json"))
  assert.equal(json?.target, "~/m.json", JSON.stringify(item.files))
  const source = item.files.find((file) => file.path === "lib/a.ts")
  assert.ok(
    source.content.includes('"@/.generated/m.json"'),
    `expected the guessed import, got: ${source.content}`,
  )
})

test("leaves a file out when the item names it in registryDependencies", async () => {
  const dir = makeFixture(
    {
      "components/ui/button.tsx":
        'import { x } from "radix-button"\nexport function Button() { return x }\n',
      "components/ui/card.tsx": "export function Card() { return null }\n",
      "components/box.tsx":
        'import { Button } from "@/components/ui/button"\nimport { Card } from "@/components/ui/card"\nexport const Box = [Button, Card]\n',
      "package.json": JSON.stringify({
        dependencies: { "radix-button": "1.0.0" },
      }),
    },
    {
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "box",
          type: "registry:component",
          registryDependencies: ["button"],
          files: [{ path: "components/box.tsx", type: "registry:component" }],
        },
      ],
    },
  )
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r", "-r"])
  assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
  const item = readItem(dir, "box")
  const targets = item.files.map((file) => file.target)
  assert.ok(targets.includes("components/ui/card.tsx"), targets.join())
  assert.ok(!targets.includes("components/ui/button.tsx"), targets.join())
  assert.ok(
    !(item.dependencies || []).includes("radix-button"),
    `expected the button's package absent, got: ${item.dependencies}`,
  )
})

const buildDeclared = async ({ declaredPath, target, importFrom }) => {
  const dir = makeFixture({
    "web/tsconfig.json": JSON.stringify({
      compilerOptions: { paths: { "generated/*": ["../.generated/*"] } },
    }),
    "web/lib/a.ts": `import metrics from "${importFrom ?? "generated/m.json"}"\nexport const a = metrics\n`,
    "web/lib/b.ts": "export const b = 1\n",
    ".generated/m.json": '{"w":1}\n',
  })
  const web = path.join(dir, "web")
  fs.writeFileSync(
    path.join(web, "registry.json"),
    JSON.stringify({
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "a",
          type: "registry:lib",
          files: [
            { path: "lib/a.ts", type: "registry:lib" },
            { path: declaredPath, type: "registry:file", target },
          ],
        },
      ],
    }),
  )
  const { code, stderr } = await runCli(["-c", web, "-o", "public/r", "-r"])
  assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
  return readItem(web, "a")
}

test("drops a leading src/ from the import and keeps it in the target", async () => {
  const item = await buildDeclared({
    declaredPath: "../.generated/m.json",
    target: "src/lib/m.json",
  })
  const json = item.files.find((file) => file.path.endsWith("m.json"))
  assert.equal(json.target, "src/lib/m.json")
  const source = item.files.find((file) => file.path === "lib/a.ts")
  assert.ok(
    source.content.includes('"@/lib/m.json"'),
    `expected the import without src/, got: ${source.content}`,
  )
})

test("keeps the inferred import for a target that starts with @", async () => {
  const item = await buildDeclared({
    declaredPath: "../.generated/m.json",
    target: "@ui/m.json",
  })
  const source = item.files.find((file) => file.path === "lib/a.ts")
  assert.ok(
    source.content.includes('"@/.generated/m.json"'),
    `expected the guessed import, got: ${source.content}`,
  )
})

test("matches a declared path written with ./", async () => {
  const item = await buildDeclared({
    declaredPath: "./lib/b.ts",
    target: "lib/x/b.ts",
    importFrom: "./b",
  })
  const targets = item.files.map((file) => file.target)
  assert.ok(targets.includes("lib/x/b.ts"), targets.join())
  assert.ok(!targets.includes("lib/b.ts"), targets.join())
  const source = item.files.find((file) => file.path === "lib/a.ts")
  assert.ok(
    source.content.includes('"@/lib/x/b"'),
    `expected the import to follow the target, got: ${source.content}`,
  )
})

test("leaves a relatively imported registryDependencies file out", async () => {
  const dir = makeFixture(
    {
      "components/ui/button.tsx": "export function Button() { return null }\n",
      "components/box.tsx":
        'import { Button } from "./ui/button"\nexport const Box = Button\n',
    },
    {
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "box",
          type: "registry:component",
          registryDependencies: ["button"],
          files: [{ path: "components/box.tsx", type: "registry:component" }],
        },
      ],
    },
  )
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r", "-r"])
  assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
  const targets = readItem(dir, "box").files.map((file) => file.target)
  assert.deepEqual(targets, ["components/box.tsx"])
})
