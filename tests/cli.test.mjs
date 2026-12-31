import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "bun:test"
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

// ~ One clean item, one with a broken import and one that misses the schema.
const makeProblems = () =>
  makeFixture(
    {
      "components/ui/broken.tsx":
        'import { helper } from "@/lib/helper"\nexport function Broken() { return helper }\n',
      "components/ui/clean.tsx": "export function Clean() { return null }\n",
      "components/ui/legacy.tsx": "export function Legacy() { return null }\n",
    },
    {
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        { name: "broken", files: [{ path: "components/ui/broken.tsx" }] },
        { name: "clean", files: [{ path: "components/ui/clean.tsx" }] },
        {
          name: "legacy",
          type: "registry:example",
          files: [{ path: "components/ui/legacy.tsx" }],
        },
      ],
    },
  )

const written = (dir) =>
  fs
    .readdirSync(path.join(dir, "public", "r"))
    .filter((file) => file !== "registry.json")
    .map((file) => file.replace(".json", ""))
    .sort()

const listed = (dir) =>
  readItem(dir, "registry")
    .items.map((item) => item.name)
    .sort()

const lastLine = (stdout) => stdout.trimEnd().split("\n").at(-1)

test("fails on each problem by default and still builds the clean item", async () => {
  const dir = makeProblems()
  const { code, stdout, stderr } = await runCli(["-c", dir, "-r"])
  assert.equal(code, 1, stderr)
  assert.match(
    stderr,
    /broken: error missing-import: "@\/lib\/helper" in components\/ui\/broken\.tsx resolves to lib\/helper, which does not exist/,
  )
  assert.match(
    stderr,
    /legacy: error invalid-item: \/type must be equal to one of the allowed values: .*registry:ui/,
  )
  assert.equal(lastLine(stdout), "Found 0 warnings and 2 errors.")
  assert.deepEqual(written(dir), ["clean"])
  assert.deepEqual(listed(dir), ["clean"])
})

test("lists a problem once when registry.json extends a detected file", async () => {
  const dir = makeFixture(
    {
      "components/broken.tsx":
        'import { helper } from "@/lib/helper"\nexport const Broken = helper\n',
      "components/clean.tsx": "export const Clean = null\n",
    },
    { items: [{ name: "broken", title: "Broken" }] },
  )
  const { code, stdout, stderr } = await runCli(["-c", dir])
  assert.equal(code, 1, stderr)
  assert.equal(lastLine(stdout), "Found 0 warnings and 1 error.")
  assert.deepEqual(written(dir), ["clean"])
})

test("writes registry.json when every item has an error", async () => {
  const dir = makeFixture({
    "components/broken.tsx":
      'import { helper } from "@/lib/helper"\nexport const Broken = helper\n',
  })
  const { code, stdout, stderr } = await runCli(["-c", dir])
  assert.equal(code, 1, stderr)
  assert.equal(lastLine(stdout), "Found 0 warnings and 1 error.")
  assert.deepEqual(listed(dir), [])
})

test("exits 0 again and writes every item with -W all", async () => {
  const dir = makeProblems()
  const { code, stdout, stderr } = await runCli(["-c", dir, "-r", "-W", "all"])
  assert.equal(code, 0, stderr)
  assert.match(stderr, /broken: warning missing-import: /)
  assert.match(stderr, /legacy: warning invalid-item: /)
  assert.equal(lastLine(stdout), "Found 2 warnings and 0 errors.")
  assert.deepEqual(written(dir), ["broken", "clean", "legacy"])
  assert.deepEqual(listed(dir), ["broken", "clean", "legacy"])
})

for (const [args, code, count, items] of [
  [["-W", "missing-import"], 1, "1 warning and 1 error", ["broken", "clean"]],
  [["--warn=invalid-item"], 1, "1 warning and 1 error", ["clean", "legacy"]],
  [["-A", "missing-import"], 1, "0 warnings and 1 error", ["broken", "clean"]],
  [["--allow", "all"], 0, "0 warnings and 0 errors", null],
  [
    ["-A", "all", "-D", "invalid-item"],
    1,
    "0 warnings and 1 error",
    ["broken", "clean"],
  ],
  [["-D", "invalid-item", "-A", "all"], 0, "0 warnings and 0 errors", null],
  [
    ["-W", "all", "--deny=missing-import"],
    1,
    "1 warning and 1 error",
    ["clean", "legacy"],
  ],
  [["-W", "all", "--deny-warnings"], 1, "2 warnings and 0 errors", null],
  [["-W", "all", "--quiet"], 0, "2 warnings and 0 errors", null],
  [
    ["-W", "all", "--quiet", "--deny-warnings"],
    1,
    "2 warnings and 0 errors",
    null,
  ],
]) {
  test(`reads ${args.join(" ")}`, async () => {
    const dir = makeProblems()
    const run = await runCli(["-c", dir, "-r", ...args])
    assert.equal(run.code, code, run.stderr)
    assert.equal(lastLine(run.stdout), `Found ${count}.`)
    assert.deepEqual(written(dir), items ?? ["broken", "clean", "legacy"])
    const shown = args.includes("--quiet")
      ? 0
      : count.match(/\d+/g).reduce((a, b) => a + +b, 0)
    assert.equal(run.stderr.match(/: (error|warning) /g)?.length ?? 0, shown)
  })
}

test("keeps the errors listed with --quiet", async () => {
  const dir = makeProblems()
  const { code, stdout, stderr } = await runCli([
    "-c",
    dir,
    "-r",
    "-W",
    "invalid-item",
    "--quiet",
  ])
  assert.equal(code, 1)
  assert.match(stderr, /error missing-import/)
  assert.doesNotMatch(stderr, /invalid-item/)
  assert.equal(lastLine(stdout), "Found 1 warning and 1 error.")
})

test("refuses an unknown check name and lists the names", async () => {
  const dir = makeProblems()
  const { code, stderr } = await runCli([
    "-c",
    dir,
    "-r",
    "-A",
    "missing-imports",
  ])
  assert.equal(code, 1)
  assert.match(
    stderr,
    /Unknown check "missing-imports" in --allow\. Use one of: all, invalid-item, missing-file, missing-import/,
  )
  assert.ok(!fs.existsSync(path.join(dir, "public")))
})

test("exits 1 on an item that throws, with every check off", async () => {
  const dir = makeFixture(
    { "components/ui/clean.tsx": "export function Clean() { return null }\n" },
    {
      items: [
        { name: "clean", files: [{ path: "components/ui/clean.tsx" }] },
        { name: "folder", files: [{ path: "components/ui" }] },
      ],
    },
  )
  const { code, stdout, stderr } = await runCli(["-c", dir, "-r", "-A", "all"])
  assert.equal(code, 1)
  assert.match(stderr, /folder: error: EISDIR/)
  assert.equal(lastLine(stdout), "Found 0 warnings and 1 error.")
  assert.deepEqual(written(dir), ["clean"])
})

test("ends a clean build with exit 0 and a count of zero", async () => {
  const dir = makeFixture({
    "components/ui/clean.tsx": "export function Clean() { return null }\n",
  })
  const { code, stdout, stderr } = await runCli(["-c", dir])
  assert.equal(code, 0)
  assert.equal(stderr, "")
  assert.equal(lastLine(stdout), "Found 0 warnings and 0 errors.")
})

for (const args of [[], ["-r"]]) {
  test(`exits 1 when no components are found (${args.join(" ") || "no flags"})`, async () => {
    const dir = makeFixture({ "public/r/registry.json": "{}" })
    const { code, stderr } = await runCli(["-c", dir, ...args])
    assert.equal(code, 1)
    assert.match(stderr, /found to build the registry from!/)
    assert.deepEqual(readItem(dir, "registry"), {})
  })
}

test("--help lists the checks and their flags", async () => {
  const { code, stdout } = await runCli(["--help"])
  assert.equal(code, 0)
  for (const text of [
    "invalid-item",
    "missing-file",
    "missing-import",
    "-W, --warn",
    "-A, --allow",
    "-D, --deny",
    "--deny-warnings",
    "--quiet",
  ]) {
    assert.ok(stdout.includes(text), `expected ${text} in: ${stdout}`)
  }
})

test("finds an import through an alias or a folder with special characters", async () => {
  const dir = makeFixture(
    {
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          paths: { "$lib/*": ["./lib/*"], "@/(new)/*": ["./app/(old)/*"] },
        },
      }),
      "app/(old)/a.ts": "export const a = 1\n",
      "app/[slug]/b.ts": "export const b = 1\n",
      "lib/c.ts": "export const c = 1\n",
      "components/box.tsx":
        'import { a } from "@/(new)/a"\nimport { b } from "@/app/[slug]/b"\nimport { c } from "$lib/c"\nexport const box = [a, b, c]\n',
    },
    { items: [{ name: "box", files: [{ path: "components/box.tsx" }] }] },
  )
  const { code, stderr } = await runCli(["-c", dir, "-r"])
  assert.equal(code, 0, stderr)
  assert.deepEqual(
    readItem(dir, "box")
      .files.map((file) => file.path)
      .sort(),
    ["app/(old)/a.ts", "app/[slug]/b.ts", "components/box.tsx", "lib/c.ts"],
  )
})

test('finds an import through the path "*"', async () => {
  const dir = makeFixture(
    {
      "tsconfig.json": JSON.stringify({
        compilerOptions: { paths: { "*": ["./src/*"] } },
      }),
      "components/box.tsx":
        'import { helper } from "lib/helper"\nexport const Box = helper\n',
      "src/lib/helper.ts": "export const helper = () => null\n",
    },
    {
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "box",
          type: "registry:component",
          files: [{ path: "components/box.tsx", type: "registry:component" }],
        },
      ],
    },
  )
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r", "-r"])
  assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
  const { files } = readItem(dir, "box")
  assert.deepEqual(
    files.map((file) => file.path),
    ["components/box.tsx", "src/lib/helper.ts"],
  )
  assert.match(files[0].content, /from "@\/lib\/helper"/)
})

test("keeps the path when a folder has an alias of its own", async () => {
  const tsconfig = JSON.stringify({
    compilerOptions: {
      paths: { "@/components/*": ["./components/*"], "@/*": ["./*"] },
    },
  })
  const card =
    'import { Button } from "@/components/ui/button"\n\nexport const Card = () => <Button />\n'
  const item = (registryDependencies) => ({
    name: "card",
    type: "registry:component",
    ...(registryDependencies && { registryDependencies }),
    files: [{ path: "components/card.tsx", type: "registry:component" }],
  })

  const declared = makeFixture(
    { "tsconfig.json": tsconfig, "components/card.tsx": card },
    {
      name: "x",
      homepage: "https://example.com",
      items: [item(["button"])],
    },
  )
  const fromRegistry = await runCli(["-c", declared, "-o", "public/r", "-r"])
  assert.equal(
    fromRegistry.code,
    0,
    `expected exit 0, got ${fromRegistry.code}: ${fromRegistry.stderr}`,
  )
  const registryItem = readItem(declared, "card")
  assert.deepEqual(
    registryItem.files.map((file) => file.target),
    ["components/card.tsx"],
  )
  assert.match(registryItem.files[0].content, /"@\/components\/ui\/button"/)

  const local = makeFixture(
    {
      "tsconfig.json": tsconfig,
      "components/card.tsx": card,
      "components/ui/button.tsx": "export function Button() { return null }\n",
    },
    {
      name: "x",
      homepage: "https://example.com",
      items: [item()],
    },
  )
  const inferred = await runCli(["-c", local, "-o", "public/r", "-r"])
  assert.equal(
    inferred.code,
    0,
    `expected exit 0, got ${inferred.code}: ${inferred.stderr}`,
  )
  const inferredItem = readItem(local, "card")
  assert.deepEqual(
    inferredItem.files.map((file) => file.target),
    ["components/card.tsx", "components/ui/button.tsx"],
  )
  assert.match(inferredItem.files[0].content, /"@\/components\/ui\/button"/)
})

test("cuts the folder of a root alias, not of a folder's own alias", async () => {
  for (const [from, file, to, paths] of [
    [
      "~/components/card",
      "app/components/card.tsx",
      "components/card",
      { "~/*": ["./app/*"] },
    ],
    [
      "~/config/card",
      "app/config/card.tsx",
      "config/card",
      { "~/*": ["./app/*"] },
    ],
    [
      "@acme/ui/components/card",
      "packages/ui/components/card.tsx",
      "components/card",
      { "@acme/ui/*": ["./packages/ui/*"] },
    ],
    [
      "~/components/card",
      "app/components/card.tsx",
      "components/card",
      { "~/components/*": ["./app/components/*"], "~/*": ["./app/*"] },
    ],
    [
      "@/components/card",
      "src/components/card.tsx",
      "components/card",
      { "@/components/*": ["./src/components/*"], "@/*": ["./src/*"] },
    ],
    [
      "@features/card",
      "features/card.tsx",
      "features/card",
      { "@features/*": ["./features/*"], "@/*": ["./*"] },
    ],
    [
      "@/ui/card",
      "components/shadcn/card.tsx",
      "components/shadcn/card",
      { "@/ui/*": ["./components/shadcn/*"], "@/*": ["./*"] },
    ],
  ]) {
    const dir = makeFixture(
      {
        "tsconfig.json": JSON.stringify({ compilerOptions: { paths } }),
        "components/box.tsx": `import { Card } from "${from}"\nexport const Box = Card\n`,
        [file]: "export const Card = () => null\n",
      },
      {
        name: "x",
        homepage: "https://example.com",
        items: [
          {
            name: "box",
            type: "registry:component",
            files: [{ path: "components/box.tsx", type: "registry:component" }],
          },
        ],
      },
    )
    const { code, stderr } = await runCli(["-c", dir, "-o", "public/r", "-r"])
    assert.equal(code, 0, `${from}: ${stderr}`)
    const { files } = readItem(dir, "box")
    const box = files.find((entry) => entry.path === "components/box.tsx")
    const card = files.find((entry) => entry.path === file)
    assert.equal(card.target, `${to}.tsx`, from)
    assert.ok(box.content.includes(`"@/${to}"`), `${from}: ${box.content}`)
  }
})

test("reads an import in a comment or a template literal as text", async () => {
  const dir = makeFixture({
    "components/box.tsx": [
      '// import { a } from "@/text/a"',
      'import { one } from "@/real/one"',
      "/*",
      'import { b } from "@/text/b"',
      "*/",
      'import { two } from "@/real/two"',
      "// the import isn't one to change by hand",
      'void one; import { important as three } from "@/real/three"',
      "export const code = `",
      "\\`\\`\\`tsx",
      'import { c } from "@/text/c"`',
      'import { four } from "@/real/four"',
      'export const line = `import x from "@/text/${one}"`',
      'export const fence = "```tsx"',
      'export const next = `import x from "@/text/${two}"`',
      "export const text = 'import { d } from \"@/text/d\"'",
      "",
    ].join("\n"),
  })
  const { code, stdout, stderr } = await runCli(["-c", dir])
  assert.equal(code, 1)
  assert.deepEqual(
    [...stderr.matchAll(/missing-import: "([^"]*)"/g)].map((match) => match[1]),
    ["@/real/one", "@/real/two", "@/real/three", "@/real/four"],
  )
  assert.equal(lastLine(stdout), "Found 0 warnings and 4 errors.")
})

// ~ One clean item, one with no source file left and one with only a part of them.
const makeMissing = () =>
  makeFixture(
    {
      "components/ui/button.tsx": "export function Button() { return null }\n",
    },
    {
      items: [
        { name: "gone", files: [{ path: "components/ui/gone.tsx" }] },
        { name: "good", files: [{ path: "components/ui/button.tsx" }] },
        {
          name: "pair",
          files: [
            { path: "components/ui/button.tsx" },
            { path: "components/ui/lost.tsx" },
          ],
        },
      ],
    },
  )

test("fails on a missing source file by default and still builds the clean item", async () => {
  const dir = makeMissing()
  const { code, stdout, stderr } = await runCli(["-c", dir, "-r"])
  assert.equal(code, 1)
  assert.match(
    stderr,
    /gone: error missing-file: none of its files in registry\.json exist: components\/ui\/gone\.tsx/,
  )
  assert.match(
    stderr,
    /pair: error missing-file: "components\/ui\/lost\.tsx" in registry\.json does not exist/,
  )
  assert.equal(lastLine(stdout), "Found 0 warnings and 2 errors.")
  assert.deepEqual(written(dir), ["good"])
  assert.deepEqual(listed(dir), ["good"])
})

for (const [args, count] of [
  [["-W", "missing-file"], 2],
  [["-W", "all"], 2],
  [["-A", "missing-file"], 0],
]) {
  test(`builds an item from the files it has left with ${args.join(" ")}`, async () => {
    const dir = makeMissing()
    const { code, stdout, stderr } = await runCli(["-c", dir, "-r", ...args])
    assert.equal(code, 0, stderr)
    assert.equal(stderr.match(/: warning missing-file: /g)?.length ?? 0, count)
    assert.equal(lastLine(stdout), `Found ${count} warnings and 0 errors.`)
    assert.deepEqual(written(dir), ["good", "pair"])
    assert.deepEqual(
      readItem(dir, "pair").files.map((file) => file.path),
      ["components/ui/button.tsx"],
    )
  })
}

test("resolves an import to the file of that very name", async () => {
  const dir = makeFixture(
    {
      "components/a.test.tsx": "export const test = null\n",
      "components/a.tsx": "export const a = null\n",
      "components/b.tsx": "export const b = null\n",
      "components/b.web.tsx": "export const web = null\n",
      "components/c.test.tsx": "export const test = null\n",
      "components/c/index.test.tsx": "export const test = null\n",
      "components/c/index.tsx": "export const c = null\n",
      "components/folder/index.test.tsx": "export const folder = null\n",
      "components/only.test.tsx": "export const only = null\n",
      "components/box.tsx": [
        'import { a } from "@/components/a"',
        'import { b } from "./b"',
        'import { c } from "@/components/c"',
        'import { folder } from "@/components/folder"',
        'import { only } from "./only"',
        "export const box = [a, b, c, folder, only]",
        "",
      ].join("\n"),
    },
    { items: [{ name: "box", files: [{ path: "components/box.tsx" }] }] },
  )
  const { code, stderr } = await runCli(["-c", dir, "-r"])
  assert.equal(code, 0, stderr)
  assert.deepEqual(
    readItem(dir, "box")
      .files.map((file) => file.path)
      .sort(),
    [
      "components/a.tsx",
      "components/b.tsx",
      "components/box.tsx",
      "components/c/index.tsx",
      "components/folder/index.test.tsx",
      "components/only.test.tsx",
    ],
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

test("keeps a declared target and the import that follows it", async () => {
  const item = await buildDeclared({
    declaredPath: "../.generated/m.json",
    target: "lib/m.json",
  })
  const json = item.files.find((file) => file.path.endsWith("m.json"))
  assert.equal(json?.target, "lib/m.json", JSON.stringify(item.files))
  const source = item.files.find((file) => file.path === "lib/a.ts")
  assert.ok(
    source.content.includes('"@/lib/m.json"'),
    `expected the import to follow the target, got: ${source.content}`,
  )
})

test("reads an empty target as no target", async () => {
  const dir = makeFixture(
    {
      "components/box.tsx":
        'import { Button } from "@/registry/new-york/ui/button"\nexport const Box = Button\n',
      "registry/new-york/ui/button.tsx": "export const Button = () => null\n",
    },
    {
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "test",
      homepage: "https://example.com",
      items: [
        {
          name: "box",
          type: "registry:component",
          files: [
            { path: "components/box.tsx", type: "registry:component" },
            {
              path: "registry/new-york/ui/button.tsx",
              type: "registry:ui",
              target: "",
            },
          ],
        },
      ],
    },
  )
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r", "-r"])
  assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
  const { files } = readItem(dir, "box")
  assert.deepEqual(
    files.map((file) => file.target),
    ["components/box.tsx", "components/ui/new-york/button.tsx"],
  )
  assert.match(files[0].content, /from "@\/components\/ui\/new-york\/button"/)
})

test("keeps the inferred import when a declared target is not a plain path", async () => {
  const item = await buildDeclared({
    declaredPath: "../.generated/m.json",
    target: "~/m.json",
  })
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

test("asks for no local copy of a registryDependencies file", async () => {
  const files = {
    "components/box.tsx":
      'import { Button } from "@/components/ui/button"\nimport { Card } from "./ui/card"\nexport const box = [Button, Card]\n',
  }
  const item = {
    name: "box",
    registryDependencies: ["button", "card"],
    files: [{ path: "components/box.tsx" }],
  }
  const dir = makeFixture(files, { items: [item] })
  const { code, stdout, stderr } = await runCli(["-c", dir, "-r"])
  assert.equal(code, 0, stderr)
  assert.equal(lastLine(stdout), "Found 0 warnings and 0 errors.")
  const [box] = readItem(dir, "box").files
  assert.match(box.content, /"@\/components\/ui\/button"/)
  assert.match(box.content, /"@\/components\/ui\/card"/)
})

test("still reports a missing ui file that registryDependencies does not name", async () => {
  for (const [name, dependency] of [
    ["input", "button"],
    ["button-group", "button"],
    ["button", "button-group"],
  ]) {
    const dir = makeFixture(
      {
        "components/box.tsx": `import { X } from "@/components/ui/${name}"\nexport const box = X\n`,
      },
      {
        items: [
          {
            name: "box",
            registryDependencies: [dependency],
            files: [{ path: "components/box.tsx" }],
          },
        ],
      },
    )
    const { code, stdout, stderr } = await runCli(["-c", dir, "-r"])
    assert.equal(code, 1)
    assert.ok(
      stderr.includes(`error missing-import: "@/components/ui/${name}"`),
      stderr,
    )
    assert.equal(lastLine(stdout), "Found 0 warnings and 1 error.")
  }
})

test("reports a missing import whatever comment stands before it", async () => {
  for (const source of [
    '// lints src/**/*.ts\nimport { helper } from "@/lib/helper"\n',
    '// one lone ` in a comment\nimport { helper } from "@/lib/helper"\n',
    'import {\n  helper, // import helper\n} from "@/lib/helper"\n',
    'const glob = "src/**/*.ts"\nimport { helper } from "@/lib/helper"\n',
    '/* never closed\nimport { helper } from "@/lib/helper"\n',
    '` never closed\nimport { helper } from "@/lib/helper"\n',
    "const p = <p>don't</p>\nimport { helper } from \"@/lib/helper\"\nconst q = <p>can't</p>\n",
    'const r = /[/`]/\nimport { helper } from "@/lib/helper"\nconst t = `a`\n',
    'const r = [/"/, /\'/g]\nimport { helper } from "@/lib/helper"\nconst t = "a"\n',
    'const t = `${a ? `it\'s {` : "`"}`\nimport { helper } from "@/lib/helper"\nconst u = `a`\n',
    'const u = "https://x.dev"; import { helper } from "@/lib/helper"\n',
    'const s = "a \\" b"; import { helper } from "@/lib/helper"\n',
    '// lints src/**/*.ts\r\nimport { helper } from "@/lib/helper"\r\n',
  ]) {
    const dir = makeFixture({ "components/box.tsx": source })
    const { code, stdout, stderr } = await runCli(["-c", dir])
    assert.equal(code, 1, source)
    assert.match(stderr, /error missing-import: "@\/lib\/helper"/, source)
    assert.equal(lastLine(stdout), "Found 0 warnings and 1 error.", source)
  }
})

test("reads a real import that follows a comment holding the word import", async () => {
  const files = (third) => ({
    "lib/a.css": "body {}\n",
    "lib/a.ts": [
      "// import order matters",
      'import "./a.css"',
      third,
      'import { nanoid } from "nanoid"',
      "",
      "export const a = [nanoid]",
      "",
    ].join("\n"),
  })
  const registry = {
    name: "test",
    homepage: "https://example.com",
    items: [
      {
        name: "a",
        type: "registry:lib",
        files: [{ path: "lib/a.ts", type: "registry:lib" }],
      },
    ],
  }

  const dir = makeFixture(files('import { z } from "zod"'), registry)
  const { code, stderr } = await runCli(["-c", dir, "-o", "public/r", "-r"])
  assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
  assert.deepEqual(readItem(dir, "a").dependencies, ["nanoid", "zod"])

  const missing = makeFixture(files('import x from "./gone"'), registry)
  const run = await runCli(["-c", missing, "-o", "public/r", "-r"])
  assert.equal(run.code, 1)
  assert.match(
    run.stderr,
    /error missing-import: "\.\/gone" in lib\/a\.ts resolves to lib\/gone, which does not exist/,
  )
})

test("follows an import in example code whose file exists", async () => {
  const dir = makeFixture(
    {
      "registry/ui/button.tsx": "export const Button = () => null\n",
      "components/box.tsx":
        'export const sample = `import { Button } from "@/registry/ui/button"`\n',
    },
    { items: [{ name: "box", files: [{ path: "components/box.tsx" }] }] },
  )
  const { code, stderr } = await runCli(["-c", dir, "-r"])
  assert.equal(code, 0, stderr)
  const box = readItem(dir, "box").files.find(
    (file) => file.path === "components/box.tsx",
  )
  assert.match(box.content, /"@\/components\/ui\/button"/)
})

test("reads a broken relative import as missing-import", async () => {
  const files = {
    "components/box.tsx": [
      '// import { old } from "./old"',
      'import { helper } from "./missing"',
      "export const box = helper",
      'export const sample = `import { a } from "./sample"`',
      "",
    ].join("\n"),
  }
  const strict = await runCli(["-c", makeFixture(files)])
  assert.equal(strict.code, 1)
  assert.match(
    strict.stderr,
    /error missing-import: "\.\/missing" in components\/box\.tsx resolves to components\/missing, which does not exist/,
  )
  assert.equal(lastLine(strict.stdout), "Found 0 warnings and 1 error.")

  const dir = makeFixture(files)
  const { code } = await runCli(["-c", dir, "-W", "missing-import"])
  assert.equal(code, 0)
  assert.deepEqual(written(dir), ["box"])
})

for (const args of [[], ["-W", "all"], ["-A", "all"]]) {
  test(`lists an item with no name as an error and builds the others (${args.join(" ") || "no flags"})`, async () => {
    const dir = makeFixture(
      { "components/box.tsx": "export const box = null\n" },
      {
        items: [
          { name: "box", files: [{ path: "components/box.tsx" }] },
          { type: "registry:ui", files: [{ path: "components/box.tsx" }] },
        ],
      },
    )
    const { code, stdout, stderr } = await runCli(["-c", dir, "-r", ...args])
    assert.equal(code, 1)
    assert.match(stderr, /item 2 in registry\.json: error: it has no name/)
    assert.equal(lastLine(stdout), "Found 0 warnings and 1 error.")
    assert.deepEqual(written(dir), ["box"])
    assert.deepEqual(listed(dir), ["box"])
  })
}

test("lists each broken file of one name", async () => {
  const broken =
    'import { helper } from "@/lib/helper"\nexport const a = helper\n'
  const dir = makeFixture(
    { "components/a.tsx": broken, "components/ui/a.tsx": broken },
    { items: [{ name: "a", title: "A" }] },
  )
  const { code, stderr } = await runCli(["-c", dir])
  assert.equal(code, 1)
  assert.deepEqual(
    stderr.match(/^.*components\S*a\.tsx: error missing-import/gm)?.length,
    2,
    stderr,
  )
  assert.doesNotMatch(stderr, /- a: error/)
})

test("reads a sample import in a nested template as text", async () => {
  const dir = makeFixture({
    "components/box.tsx": [
      'export const a = `${x ? `it\'s {` : "`"}',
      'import { one } from "@/text/one"',
      "${`",
      'import { two } from "@/text/two"',
      "`}`",
      "",
    ].join("\n"),
  })
  const { code, stdout, stderr } = await runCli(["-c", dir])
  assert.equal(code, 0, stderr)
  assert.equal(lastLine(stdout), "Found 0 warnings and 0 errors.")
})

test("builds a good file that shares its name with a failed one", async () => {
  const dir = makeFixture({
    "components/a.tsx":
      'import { helper } from "@/lib/helper"\nexport const a = helper\n',
    "components/ui/a.tsx": "export const a = null\n",
  })
  const { code, stdout, stderr } = await runCli(["-c", dir])
  assert.equal(code, 1)
  assert.match(stderr, /components\/a\.tsx: error missing-import/)
  assert.equal(lastLine(stdout), "Found 0 warnings and 1 error.")
  assert.deepEqual(
    readItem(dir, "a").files.map((file) => file.path),
    ["components/ui/a.tsx"],
  )
})

test("resolves an import that carries its extension to that very file", async () => {
  const dir = makeFixture(
    {
      "components/box.module.css": ".box {}\n",
      "components/box.module.css.d.ts": "export {}\n",
      "components/btn.css": ".btn {}\n",
      "components/btn.tsx": "export const btn = null\n",
      "lib/data.json": "{}\n",
      "lib/data.json.ts": "export {}\n",
      "components/box.tsx": [
        'import styles from "./box.module.css"',
        'import { btn } from "./btn"',
        'import data from "@/lib/data.json"',
        "export const box = [styles, btn, data]",
        "",
      ].join("\n"),
    },
    { items: [{ name: "box", files: [{ path: "components/box.tsx" }] }] },
  )
  const { code, stderr } = await runCli(["-c", dir, "-r"])
  assert.equal(code, 0, stderr)
  assert.deepEqual(
    readItem(dir, "box")
      .files.map((file) => file.path)
      .sort(),
    [
      "components/box.module.css",
      "components/box.tsx",
      "components/btn.tsx",
      "lib/data.json",
    ],
  )
})

test("counts one schema fault once and names a wrong registryDependencies", async () => {
  const dir = makeFixture(
    { "components/box.tsx": "export const box = null\n" },
    {
      items: [
        {
          name: "font",
          type: "registry:font",
          files: [{ path: "components/box.tsx" }],
        },
        {
          name: "text",
          registryDependencies: "button",
          files: [{ path: "components/box.tsx" }],
        },
        {
          name: "map",
          registryDependencies: { button: 1 },
          files: [{ path: "components/box.tsx" }],
        },
      ],
    },
  )
  const { code, stdout, stderr } = await runCli(["-c", dir, "-r"])
  assert.equal(code, 1)
  assert.match(stderr, /font: error invalid-item: .*'font'/)
  assert.match(
    stderr,
    /text: error invalid-item: \/registryDependencies must be array/,
  )
  assert.match(
    stderr,
    /map: error invalid-item: \/registryDependencies must be array/,
  )
  assert.equal(lastLine(stdout), "Found 0 warnings and 3 errors.")
})

test("names a target that is not text, and -W all still writes the item", async () => {
  const item = { name: "a", files: [{ path: "lib/a.ts", target: 5 }] }
  const dir = makeFixture(
    { "lib/a.ts": "export const a = 1\n" },
    { items: [item] },
  )
  const { code, stderr } = await runCli(["-c", dir, "-r"])
  assert.equal(code, 1)
  assert.match(
    stderr,
    /a: error invalid-item: \/files\/0\/target must be string/,
  )
  const warned = await runCli(["-c", dir, "-r", "-W", "all"])
  assert.equal(warned.code, 0, warned.stderr)
  assert.equal(readItem(dir, "a").name, "a")
})

test("lists every problem of a long list through a pipe", async () => {
  const theme = Object.fromEntries(
    Array.from({ length: 3000 }, (_, i) => [`${"long-".repeat(40)}${i}`, i]),
  )
  const dir = makeFixture(
    { "components/box.tsx": "export const box = null\n" },
    {
      items: [
        {
          name: "box",
          files: [{ path: "components/box.tsx" }],
          cssVars: { theme },
        },
      ],
    },
  )
  const { code, stdout, stderr } = await runCli(["-c", dir, "-r"])
  assert.equal(code, 1)
  const count = Number(lastLine(stdout).match(/and (\d+) errors/)[1])
  assert.ok(count >= 3000, lastLine(stdout))
  assert.equal(stderr.match(/error invalid-item/g).length, count)
})

test("writes the style item of a globals.css with @apply in :root", async () => {
  const dir = makeFixture({
    "app/globals.css":
      ":root {\n  --radius: 1rem;\n  @apply antialiased;\n}\n.dark {\n  --radius: 2rem;\n}\n",
    "components/box.tsx": "export const box = null\n",
  })
  const { code, stdout, stderr } = await runCli(["-c", dir])
  assert.equal(code, 0, stderr)
  assert.equal(lastLine(stdout), "Found 0 warnings and 0 errors.")
  assert.deepEqual(readItem(dir, "style").cssVars, {
    light: { radius: "1rem" },
    dark: { radius: "2rem" },
  })
})

for (const good of ["theme.v2", "theme"]) {
  test(`builds a good ${good} beside a failed theme.v1`, async () => {
    const dir = makeFixture(
      {
        "components/one.tsx":
          'import { helper } from "@/lib/helper"\nexport const one = helper\n',
        "components/two.tsx": "export const two = null\n",
      },
      {
        items: [
          { name: "theme.v1", files: [{ path: "components/one.tsx" }] },
          { name: good, files: [{ path: "components/two.tsx" }] },
        ],
      },
    )
    const { code, stdout } = await runCli(["-c", dir, "-r"])
    assert.equal(code, 1)
    assert.equal(lastLine(stdout), "Found 0 warnings and 1 error.")
    assert.deepEqual(
      readItem(dir, "theme").files.map((file) => file.path),
      ["components/two.tsx"],
    )
  })
}

test("renames a file to kebab-case and follows its imports and re-exports", async () => {
  const code = (name) =>
    [
      `import { a } from "./${name}"`,
      `import type { B } from "./${name}"`,
      `export * from "./${name}"`,
      `export { a as c } from "./${name}"`,
      `export type { B as D } from "./${name}"`,
      "export const e: B = a",
      "",
    ].join("\n")
  const dir = fs.realpathSync.native(
    makeFixture({
      "src/useThing.ts": 'export type B = string\nexport const a: B = "a"\n',
      "src/index.ts": code("useThing"),
    }),
  )
  // ~ The codemod renames with "git mv" in the current folder, so git needs its long path on Windows.
  execFileSync("git", ["init", "-q"], { cwd: dir })
  execFileSync("git", ["add", "."], { cwd: dir })
  const run = await runCli(["--codemod-camel-to-kebab"], { cwd: dir })
  assert.equal(run.code, 0, run.stderr)
  assert.deepEqual(fs.readdirSync(path.join(dir, "src")).sort(), [
    "index.ts",
    "use-thing.ts",
  ])
  assert.equal(
    fs.readFileSync(path.join(dir, "src/index.ts"), "utf8"),
    code("use-thing"),
  )
})

const card = "components/card.tsx"
const packages = ["clsx", "tailwind-merge"]
const [plain, newYork] = ["lib/utils.ts", "registry/new-york/lib/utils.ts"]

for (const [utils, target, args, targets, dependencies, from] of [
  [plain, "~/lib/utils.ts", [], [card], [], "@/lib/utils"],
  [plain, "src/lib/utils.ts", [], [card], [], "@/lib/utils"],
  [plain, "./lib/utils.ts", [], [card], [], "@/lib/utils"],
  [plain, "@lib/utils.ts", [], [card], [], "@/lib/utils"],
  [newYork, "lib/utils.ts", [], [card], [], "@/lib/utils"],
  [plain, "lib/cn.ts", [], [card, "lib/cn.ts"], packages, "@/lib/cn"],
  [
    "utils/cn.ts",
    "utils/cn.ts",
    [],
    [card, "utils/cn.ts"],
    packages,
    "@/utils/cn",
  ],
  [
    plain,
    "~/lib/utils.ts",
    ["-u"],
    [card, "~/lib/utils.ts"],
    packages,
    "@/lib/utils",
  ],
]) {
  test(`${targets.length > 1 ? "keeps" : "leaves out"} ${utils} with the target ${target} (${args.join(" ") || "no flags"})`, async () => {
    const dir = makeFixture(
      {
        [card]: `import { cn } from "@/${utils.replace(".ts", "")}"\nexport const Card = () => cn()\n`,
        [utils]:
          'import { clsx } from "clsx"\nimport { twMerge } from "tailwind-merge"\nexport const cn = (...inputs) => twMerge(clsx(inputs))\n',
      },
      {
        $schema: "https://ui.shadcn.com/schema/registry.json",
        name: "test",
        homepage: "https://example.com",
        items: [
          {
            name: "card",
            type: "registry:component",
            files: [
              { path: card, type: "registry:component" },
              { path: utils, type: "registry:lib", target },
            ],
          },
        ],
      },
    )
    const flags = ["-c", dir, "-o", "public/r", "-r", ...args]
    const { code, stderr } = await runCli(flags)
    assert.equal(code, 0, `expected exit 0, got ${code}: ${stderr}`)
    const item = readItem(dir, "card")
    assert.deepEqual(
      {
        targets: item.files.map((file) => file.target),
        dependencies: item.dependencies ?? [],
        from: item.files[0].content.match(/from "(.*)"/)[1],
      },
      { targets, dependencies, from },
    )
  })
}

// ~ Build the one item "box" from its first file, and give back that item and the run.
const buildBox = async (files, args = []) => {
  const [file] = Object.keys(files)
  const dir = makeFixture(files, {
    items: [{ name: "box", files: [{ path: file }] }],
  })
  const run = await runCli(["-c", dir, "-r", ...args])
  const item = written(dir).includes("box") ? readItem(dir, "box") : undefined
  const box = item?.files.find(({ path }) => path === file)
  return { ...run, item, content: box?.content }
}

for (const [name, file, source] of [
  [
    "JSX text that holds image/*",
    "components/box.tsx",
    'const a = <p>image/* files</p>\nimport { helper } from "@/lib/gone"\n/* end */\n',
  ],
  [
    "a lone backtick in JSX text",
    "components/box.tsx",
    'const a = <p>press ` to open</p>\nimport { helper } from "@/lib/gone"\nconst b = <p>press ` to close</p>\n',
  ],
  [
    "a backtick in the prose of an .mdx file",
    "components/box.mdx",
    'Press ` to open.\n\nimport { helper } from "@/lib/gone"\n\nPress ` to close.\n',
  ],
]) {
  test(`reads a real import below ${name}`, async () => {
    const { code, stdout, stderr } = await buildBox({ [file]: source })
    assert.equal(code, 1)
    assert.match(stderr, /error missing-import: "@\/lib\/gone"/)
    assert.equal(lastLine(stdout), "Found 0 warnings and 1 error.")
  })
}

for (const [name, source, dependencies] of [
  [
    "import foo = require() above it",
    'import foo = require("x")\nimport { nanoid } from "nanoid"\n',
    ["nanoid", "x"],
  ],
  [
    "JSX text with the word import above it",
    'const a = <p>import things</p>\nimport "zod"\nimport { nanoid } from "nanoid"\n',
    ["nanoid", "zod"],
  ],
  [
    "a comment inside it that names another path",
    'import {\n  nanoid, // from "x"\n} from "nanoid"\n',
    ["nanoid"],
  ],
  [
    'a comment with the word import above "use client"',
    '// import order\n"use client"\nimport { nanoid } from "nanoid"\n',
    ["nanoid"],
  ],
]) {
  test(`lists the package of an import with ${name}`, async () => {
    const { code, stderr, item } = await buildBox({
      "components/box.tsx": source,
    })
    assert.equal(code, 0, stderr)
    assert.deepEqual(item.dependencies, dependencies)
  })
}

const uiFiles = {
  "components/box.css": ".box {}\n",
  "registry/ui/button.tsx": "export const Button = () => null\n",
  "registry/ui/card.tsx": "export const Card = () => null\n",
}

test("rewrites the path of each real import and nothing else", async () => {
  const source = (button, css, card) =>
    [
      "// import order",
      '"use client"',
      'import foo = require("x")',
      "import {",
      '  Button, // from "x"',
      `} from ${button}`,
      `import ${css}`,
      "const a = <p>import things</p>",
      `import type { Card } from ${card}`,
      'import { nanoid } from "nanoid"',
      "",
    ].join("\n")
  const { code, stderr, content } = await buildBox({
    "components/box.tsx": source(
      '"@/registry/ui/button"',
      '"./box.css"',
      "'../registry/ui/card'",
    ),
    ...uiFiles,
  })
  assert.equal(code, 0, stderr)
  assert.equal(
    content,
    source(
      '"@/components/ui/button"',
      '"@/components/box.css"',
      "'@/components/ui/card'",
    ),
  )
})

for (const [name, above] of [
  ["an emoji and Hindi text", '// 🎉🎉 नमस्ते\nconst a = "👩‍💻 दुनिया"\n'],
  ["a byte order mark", "\uFEFF"],
]) {
  test(`rewrites the path of an import below ${name}`, async () => {
    const source = (path) => `${above}import { Button } from "${path}"\n// 🎉\n`
    const { code, stderr, content } = await buildBox({
      "components/box.tsx": source("@/registry/ui/button"),
      ...uiFiles,
    })
    assert.equal(code, 0, stderr)
    assert.equal(content, source("@/components/ui/button"))
  })
}

for (const [name, sample] of [
  ["a comment", (path) => `// import { Button } from "${path}"\n`],
  ["a string", (path) => `const a = 'import { Button } from "${path}"'\n`],
  ["a template", (path) => `const a = \`import { B } from "${path}"\`\n`],
]) {
  test(`adds no package and no file from import text in ${name}`, async () => {
    const source = (path) => sample(path) + sample("nanoid")
    const { code, stderr, item, content } = await buildBox({
      "components/box.tsx": source("@/registry/ui/button"),
      ...uiFiles,
    })
    assert.equal(code, 0, stderr)
    assert.equal(item.dependencies, undefined)
    assert.equal(item.files.length, 1)
    assert.equal(content, source("@/components/ui/button"))
  })
}

test("reads a .js file that holds JSX", async () => {
  const { code, stderr, item } = await buildBox({
    "components/box.js":
      'import { nanoid } from "nanoid"\nexport const Box = () => <p>{nanoid()}</p>\nexport const a = `import { z } from "zod"`\n',
  })
  assert.equal(code, 0, stderr)
  assert.equal(stderr, "")
  assert.deepEqual(item.dependencies, ["nanoid"])
})

test("reads a file that does not parse as plain text, and says so once", async () => {
  const files = {
    "components/box.tsx":
      'import { one } from "@/gone/one"\nconst = 4\nimport { two } from "@/gone/two"\n',
  }
  const note =
    /components\/box\.tsx does not parse \(.+\), so its imports are read as plain text/g
  const { code, stdout, stderr } = await buildBox(files)
  assert.equal(code, 1)
  assert.match(stderr, /error missing-import: "@\/gone\/one"/)
  assert.match(stderr, /error missing-import: "@\/gone\/two"/)
  assert.equal(stderr.match(note)?.length, 1, stderr)
  assert.equal(lastLine(stdout), "Found 0 warnings and 2 errors.")

  const quiet = await buildBox(files, ["--quiet"])
  assert.doesNotMatch(quiet.stderr, note)
})

test("reads the imports of an .mdx file and not those of its code fences", async () => {
  const source = (path) =>
    [
      `import { Button } from "${path}"`,
      "import {",
      "  nanoid,",
      "",
      "  customAlphabet,",
      '} from "nanoid"',
      "",
      "import things from the menu, then save.",
      "",
      "- A list",
      "",
      "  ```tsx",
      '  import { z } from "zod"',
      "  ```",
      "",
      "~~~tsx",
      'import { clsx } from "clsx"',
      `import { Card } from "${path.replace("button", "card")}"`,
      'import { gone } from "@/gone"',
      "~~~",
      "",
      'import { motion } from "motion/react"',
      "",
    ].join("\n")
  const { code, stderr, item, content } = await buildBox({
    "components/box.mdx": source("@/registry/ui/button"),
    ...uiFiles,
  })
  assert.equal(code, 0, stderr)
  assert.equal(stderr, "")
  assert.deepEqual(item.dependencies, ["motion", "nanoid"])
  assert.deepEqual(
    item.files.map((file) => file.path),
    ["components/box.mdx", "registry/ui/button.tsx"],
  )
  assert.equal(content, source("@/components/ui/button"))
})

test("reads the @import of a stylesheet, but not one in a comment", async () => {
  const source = (path) =>
    [
      '@import "tailwindcss";',
      `@import url(//host/a.css);@import "${path}";`,
      '@source "./src/*";',
      "@import 'tw-animate-css' layer(base);",
      '/* @import "./gone.css"; */',
      '// @import "./gone.scss";',
      '@import url("./other.css");',
      "",
    ].join("\n")
  const { code, stderr, item, content } = await buildBox({
    "components/main.css": source("./box.css"),
    ...uiFiles,
  })
  assert.equal(code, 0, stderr)
  assert.deepEqual(item.dependencies, ["tailwindcss", "tw-animate-css"])
  assert.deepEqual(
    item.files.map((file) => file.path),
    ["components/box.css", "components/main.css"],
  )
  assert.equal(content, source("@/components/box.css"))
})

test("reads the imports of a .vue file, but not one in a comment", async () => {
  const source = (path) =>
    [
      '<!-- import { a } from "./gone" -->',
      "<script setup>",
      '// import { b } from "./gone"',
      'const u = "https://x.dev"; import { nanoid } from "nanoid"',
      `import { Button } from "${path}"`,
      "</script>",
      "",
    ].join("\n")
  const { code, stderr, item, content } = await buildBox({
    "components/box.vue": source("@/registry/ui/button"),
    ...uiFiles,
  })
  assert.equal(code, 0, stderr)
  assert.deepEqual(item.dependencies, ["nanoid"])
  assert.equal(item.files.length, 2)
  assert.equal(content, source("@/components/ui/button"))
})

test("reads an import inside declare module", async () => {
  const { code, stderr, item } = await buildBox({
    "lib/box.d.ts":
      'declare module "*.svg" {\n  import { SVGProps } from "svg-types"\n  const a: SVGProps\n  export default a\n}\n',
  })
  assert.equal(code, 0, stderr)
  assert.deepEqual(item.dependencies, ["svg-types"])
})

for (const [name, source, dependencies] of [
  [
    "a commented-out import below a comment with the word import",
    '// import order matters\nimport "nanoid"\n// import pad from "left-pad"\n',
    ["nanoid"],
  ],
  [
    "a commented-out import over several lines",
    'import "nanoid"\n// import {\n//   a,\n// } from "lodash"\n',
    ["nanoid"],
  ],
  [
    "quotes in a comment before the path",
    'import a /* "y" */ from "nanoid"\n',
    ["nanoid"],
  ],
  [
    "a quoted name before the path",
    'import { "a b" as c } from "nanoid"\n',
    ["nanoid"],
  ],
  [
    "a default import named type",
    'import type from "nanoid"\nimport b from "zod"\n',
    ["nanoid", "zod"],
  ],
  [
    "export import foo = require()",
    'export import foo = require("nanoid")\n',
    ["nanoid"],
  ],
  [
    "an import of an empty path above it",
    'import ""\nimport { nanoid } from "nanoid"\n',
    ["nanoid"],
  ],
  [
    "import A = B.C",
    'import * as B from "nanoid"\nimport A = B.C\n',
    ["nanoid"],
  ],
]) {
  test(`lists the right packages with ${name}`, async () => {
    const { code, stderr, item } = await buildBox({
      "components/box.tsx": source,
    })
    assert.equal(code, 0, stderr)
    assert.deepEqual(item.dependencies, dependencies)
  })
}

test("follows and rewrites import foo = require() of a local file", async () => {
  const source = (path) => `import foo = require("${path}")\nexport { foo }\n`
  const { code, stderr, item, content } = await buildBox({
    "components/box.ts": source("./local"),
    "components/local.ts": "export const a = 1\n",
  })
  assert.equal(code, 0, stderr)
  assert.equal(item.files.length, 2)
  assert.equal(content, source("@/components/local"))
})

for (const [name, source] of [
  ["export from", '// import order matters\nexport * from "./a"\n'],
  [
    "import()",
    '// import on demand\nconst A = lazy(() => import("./a"))\nexport * from "./b"\n',
  ],
  [
    "import.meta",
    '// import on demand\nconst u = import.meta.url\nexport * from "./a"\n',
  ],
  ["one lone quote", '// use import "\nexport * from "./a"\n'],
  [
    "one lone quote in a file that does not parse",
    'const = 4 // use import "\nexport * from "./a"\n',
  ],
  [
    "one lone quote in a .vue file",
    '<script>\nconst a = 4 // use import "\nexport * from "./a"\n</script>\n',
  ],
]) {
  test(`copies nothing by a comment with the word import above ${name}`, async () => {
    const file = `components/box.${name.includes(".vue") ? "vue" : "tsx"}`
    const { code, stderr, item, content } = await buildBox({
      [file]: source,
      "components/a.ts": "export const a = 1\n",
      "components/b.ts": "export const b = 1\n",
    })
    assert.equal(code, 0, stderr)
    assert.equal(item.files.length, 1)
    assert.equal(item.dependencies, undefined)
    assert.equal(content, source)
  })
}

test("follows example code of a registryDependencies file only if it exists", async () => {
  const source = (path) =>
    `export const a = \`import { Button } from "${path}"\`\n`
  const item = {
    name: "box",
    registryDependencies: ["button"],
    files: [{ path: "components/box.tsx" }],
  }
  for (const [files, expected] of [
    [uiFiles, "@/components/ui/button"],
    [{}, "@/registry/ui/button"],
  ]) {
    const dir = makeFixture(
      { "components/box.tsx": source("@/registry/ui/button"), ...files },
      { items: [item] },
    )
    const { code, stderr } = await runCli(["-c", dir, "-r"])
    assert.equal(code, 0, stderr)
    const box = readItem(dir, "box").files
    assert.equal(box.length, 1)
    assert.equal(box[0].content, source(expected))
  }
})

for (const [name, file, source] of [
  [
    "prose that holds three backticks",
    "components/box.mdx",
    (path) => `Type \`\`\` to open a block.\n\nimport { B } from "${path}"\n`,
  ],
  [
    "a sentence that starts with the word import",
    "components/box.mdx",
    (path) =>
      `import the table.\n\nThen get it from "zod"\n\nimport { B } from "${path}"\n`,
  ],
  [
    "a line that starts with code in three backticks",
    "components/box.mdx",
    (path) => `\`\`\` a \`\`\` is code.\n\nimport { B } from "${path}"\n`,
  ],
  [
    "a code fence that never closes below it",
    "components/box.mdx",
    (path) => `import { B } from "${path}"\n\n\`\`\`tsx\nimport "zod"\n`,
  ],
  [
    "<!-- in the code of a sentence",
    "components/box.mdx",
    (path) =>
      `Open it with \`<!--\` here.\n\nimport { B } from "${path}"\n\n<!-- note -->\n`,
  ],
  [
    "comments outside the braces of the import",
    "components/box.vue",
    (path) =>
      `import B, // the button\n  { C } from "${path}"\nimport D, /* the box */ { E } from "./box.css"\n`,
  ],
  [
    "a code fence after each list mark, with a longer end",
    "components/box.mdx",
    (path) =>
      ["-", "*", "+", "1.", "1)"]
        .map((mark) => `${mark} ~~~tsx\n   import "zod"\n   ~~~~\n\n`)
        .join("") + `import { B } from "${path}"\n`,
  ],
  [
    "/* in a sentence",
    "components/box.mdx",
    (path) =>
      `Every route under /* needs auth.\n\nimport { B } from "${path}"\n\n{/* note */}\n`,
  ],
  [
    "/* and <!-- in the text of a tag",
    "components/box.vue",
    (path) =>
      `<p>under /* or <!-- here</p>\nimport { B } from "${path}"\n/* a */\n<!-- b -->\n`,
  ],
  [
    "a brace in a comment inside the braces of the import",
    "components/box.vue",
    (path) =>
      `import {\n  A, // the {\n  B,\n} from "${path}"\nimport {\n  C, /* } */\n} from "./box.css"\n`,
  ],
  [
    "an indented script",
    "components/box.md",
    (path) => `<script setup>\n  import { B } from "${path}"\n</script>\n`,
  ],
  [
    "a byte order mark",
    "components/box.mdx",
    (path) => `\uFEFFimport { B } from "${path}"\n`,
  ],
  [
    "a code fence with a blank line right below an import",
    "components/box.mdx",
    (path) =>
      `import "./box.css"\n\`\`\`tsx\nconst a = 1\n\nimport "zod"\n\`\`\`\n\nimport { B } from "${path}"\n`,
  ],
  [
    "two scripts and no blank line",
    "components/box.md",
    (path) =>
      `<script>\nimport "./box.css"\n</script>\n<script setup>\nimport { B } from "${path}"\n</script>\n`,
  ],
  [
    "a tag on the next line",
    "components/box.mdx",
    (path) => `import { B } from "${path}"\n<B />\n`,
  ],
  [
    "a quote mark before it",
    "components/box.md",
    (path) => `> import { B } from "${path}"\n`,
  ],
  [
    "code fences in a list, in a quote and in a longer fence",
    "components/box.mdx",
    (path) =>
      `1. \`\`\`tsx\n   import "zod"\n   \`\`\`\n\n- \`\`\`tsx\n  import "zod"\n  \`\`\`\n\n> ~~~tsx\n> import "zod"\n> ~~~\n\n\`\`\`\n\`\`\`tsx\nimport "zod"\n\`\`\`\n\n\`\`\`\`md\n\`\`\`tsx\nimport "zod"\n\`\`\`\n\`\`\`\`\n\nimport { B } from "${path}"\n`,
  ],
  [
    "a brace on the same line",
    "components/box.scss",
    (path) => `.a { @import "${path}"; }\n`,
  ],
  [
    "a style tag on the same line",
    "components/box.svelte",
    (path) => `<style>@import "${path}";</style>\n`,
  ],
  [
    "a script tag on the same line",
    "components/box.vue",
    (path) => `<script>import { B } from "${path}"</script>\n`,
  ],
  [
    "@charset on the same line",
    "components/main.css",
    (path) =>
      `\uFEFF@charset "utf-8";@import "./box.css";.a {} @import "${path}";\n`,
  ],
  [
    "a byte order mark in a stylesheet",
    "components/main.css",
    (path) => `\uFEFF@import "${path}";\n`,
  ],
  [
    "a byte order mark in a .vue file",
    "components/box.vue",
    (path) => `\uFEFFimport { B } from "${path}"\n`,
  ],
  [
    "comments that end on the same line",
    "components/box.astro",
    (path) =>
      `/* a\n*/ import "./box.css"\n<!-- a --> import { B } from "${path}"\n`,
  ],
  [
    "# before it",
    "components/box.graphql",
    (path) => `#import "./box.css"\n# import B from "${path}"\n`,
  ],
  [
    "declare module on the same line of a file that does not parse",
    "components/box.ts",
    (path) => `const = 4\ndeclare module "a" { import { B } from "${path}" }\n`,
  ],
]) {
  test(`reads the import of a file with ${name}`, async () => {
    // ~ The same text with Windows line ends reads the same.
    for (const end of ["\n", "\r\n"]) {
      const text = (path, css) =>
        source(path).replace("./box.css", css).replaceAll("\n", end)
      const { code, stderr, item, content } = await buildBox({
        [file]: text("@/registry/ui/button", "./box.css"),
        ...uiFiles,
      })
      assert.equal(code, 0, stderr)
      assert.equal(item.dependencies, undefined)
      const paths = item.files.map((file) => file.path)
      assert.ok(paths.includes("registry/ui/button.tsx"), paths.join())
      assert.equal(
        paths.includes("components/box.css"),
        source("").includes("./box.css"),
      )
      assert.equal(
        content,
        text("@/components/ui/button", "@/components/box.css"),
      )
    }
  })
}

for (const [name, file, source] of [
  [
    "a string of a .vue file",
    "components/box.vue",
    (path) => `const a = 'import { B } from "${path}"'\n`,
  ],
  [
    "a template on one line of a .svelte file",
    "components/box.svelte",
    (path) => `const a = \`import { B } from "${path}"\`\n`,
  ],
  [
    "a comment after code in an .astro file",
    "components/box.astro",
    (path) => `const a = 1 // import { B } from "${path}"\n`,
  ],
  [
    "a string of a file that does not parse",
    "components/box.tsx",
    (path) => `const = 'import { B } from "${path}"'\n`,
  ],
  [
    "a string of a .json file",
    "components/box.json",
    (path) => `["import { B } from '${path}'"]\n`,
  ],
  [
    'a string after a line break written as "\\n"',
    "components/box.json",
    (path) => `["a\\nimport { B } from '${path}'"]\n`,
  ],
  [
    "a line of a .vue file that // takes out",
    "components/box.vue",
    (path) => `  // foo(); import { B } from "${path}"\n`,
  ],
  [
    "each place where a comment can open",
    "components/box.astro",
    (path) =>
      ["/*", "*/ /*", "*/\nfoo(); /*", "*/\n  <!--", "-->\n"].join(
        `\nimport { B } from "${path}"\n`,
      ),
  ],
  [
    "a comment after code of a .vue file",
    "components/box.vue",
    (path) => `foo() /* import { B } from "${path}" */\n`,
  ],
  [
    "a comment after a tag of a .vue file",
    "components/box.vue",
    (path) => `<p><!--\nimport { B } from "${path}"\n--></p>\n`,
  ],
  [
    "a comment after code of a stylesheet",
    "components/main.css",
    (path) => `.a { color: red; } /*\n@import "${path}";\n*/\n`,
  ],
  [
    "a comment of an .mdx file",
    "components/box.mdx",
    (path) => `{/*\nimport { B } from "${path}"\n*/}\n`,
  ],
]) {
  test(`passes over import text in ${name}, and rewrites its path`, async () => {
    const text = (path) => source(path) + source("./gone") + source("nanoid")
    const { code, stderr, item, content } = await buildBox({
      [file]: text("@/registry/ui/button"),
      ...uiFiles,
    })
    assert.equal(code, 0, stderr)
    assert.equal(item.dependencies, undefined)
    assert.equal(item.files.length, 1)
    assert.equal(content, text("@/components/ui/button"))
  })
}

for (const file of ["components/box.mdx", "components/box.vue"]) {
  test(`reads an import on a line of its own in a template of ${file}`, async () => {
    const { code, stderr } = await buildBox({
      [file]: 'const a = \`\nimport { B } from "./gone"\n\`\n',
    })
    assert.equal(code, 1)
    assert.match(stderr, /error missing-import: "\.\/gone"/)
  })
}

const long = 30_000

for (const [name, file, line] of [
  [
    "a comment with the word import on every second line",
    "components/box.tsx",
    (i) => `// import order ${i}\nconst a${i} = ${i}\n`,
  ],
  [
    "a name that ends in import on every line",
    "components/box.tsx",
    (i) => `const a${i}_import = 1\n`,
  ],
  [
    "a brace in a comment on every line below an open import",
    "components/box.vue",
    (i) => `${i ? "" : "import {\n"}a${i}, // the {\n`,
  ],
  [
    "@import and no path on every second line",
    "components/box.css",
    (i) => `@import order ${i}\n.a${i} {}\n`,
  ],
]) {
  test(
    `reads a long file in time with ${name}`,
    // ~ A pattern that reads on to the end of the file from each line takes longer.
    { timeout: 10_000 },
    async () => {
      const source = Array.from({ length: long }, (_, i) => line(i)).join("")
      const { code, stderr, content } = await buildBox({ [file]: source })
      assert.equal(code, 0, stderr)
      assert.equal(content, source)
    },
  )
}
