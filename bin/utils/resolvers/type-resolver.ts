import fs from "node:fs"
import path from "node:path"
import { regex } from "@/constants/regex"
import { listFiles } from "@/utils/files"
import { transformer, type Declared } from "@/utils/transformer"
import { escapePath } from "tinyglobby"

// ~ Prefer the file of that very name, so "button" is button.tsx and not button.test.tsx or button.css.
const pickFile = (files: string[], current: string) => {
  const named = (name: string) => {
    const same = files.filter((file) => file.replace(/\.[^/.]+$/, "") === name)
    return same.find((file) => /\.[cm]?[jt]sx?$/.test(file)) || same[0]
  }
  return (
    files.find((file) => file === current) ||
    named(current) ||
    named(`${current}/index`) ||
    files.find((file) => file.startsWith(current + ".")) ||
    files.find((file) => file.startsWith(current + "/index")) ||
    current
  )
}

export const resolveAliasedImport = async ({
  cwd,
  current,
  aliases,
}: {
  cwd: string
  aliases: Record<string, string>
  current: string
}) => {
  const alias = Object.keys(aliases).find((alias) =>
    current.startsWith(alias.replace(/\.\//g, "").replace(/\.\.\//g, "")),
  )
  if (alias !== undefined && current.startsWith(alias)) {
    current = aliases[alias] + current.slice(alias.length)
  }
  current = current.replace(/^\.\//g, "")
  const files = await listFiles({ cwd, patterns: escapePath(current) })
  current = pickFile(files, current)
  return current.replace(cwd + "/", "")
}

export const resolveRelativeImport = async ({
  cwd,
  filepath,
  current,
}: {
  cwd: string
  filepath: string
  current: string
}) => {
  // ~ The glob reads and returns "/" on every system.
  current = path
    .relative(cwd, path.resolve(cwd, path.dirname(filepath as string), current))
    .replaceAll(path.sep, "/")
  const files = await listFiles({ cwd, patterns: escapePath(current) })
  current = pickFile(files, current)
  return current.replace(cwd + "/", "")
}

// ~ The end of the comment, string, template or regex that opens at "at". One that never closes is none.
const endOfText = (content: string, at: number): number | undefined => {
  const match = (pattern: RegExp) => {
    pattern.lastIndex = at
    return pattern.test(content) ? pattern.lastIndex : undefined
  }
  if (content.startsWith("//", at)) return match(/.*/y)
  if (content.startsWith("/*", at)) return match(/\/\*[\s\S]*?\*\//y)
  // ~ A quoted string ends at its line's end too.
  if (/["']/.test(content[at]))
    return match(/(["'])(?:\\[\s\S]|(?!\1)[^\\\n])*\1?/y)
  if (content[at] === "/") {
    const before = content.slice(Math.max(0, at - 50), at).trimEnd()
    if (!/(?:[(,=:[!&|?{;]|=>|\breturn)$/.test(before)) return
    return match(/\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\//y)
  }
  if (content[at] !== "`") return

  // ~ Code stands in "${" and its "}", and can hold a string or a template of its own.
  let braces = 0
  for (at++; at < content.length; at++) {
    if (!braces) {
      if (content[at] === "`") return at + 1
      if (content[at] === "\\") at++
      else if (content.startsWith("${", at)) {
        braces = 1
        at++
      }
    } else if (content[at] === "{") braces++
    else if (content[at] === "}") braces--
    else {
      const end = endOfText(content, at)
      if (end) at = end - 1
      else if (content[at] === "`") return
    }
  }
}

const textRanges = (content: string) => {
  const ranges: { start: number; end: number }[] = []
  for (let at = 0; at < content.length; at++) {
    const end = endOfText(content, at)
    if (!end) continue
    ranges.push({ start: at, end })
    at = end - 1
  }
  return ranges
}

// ~ The import statements. One in a comment, a string or a template is text, not an import of the file.
export const importStatements = (content: string) => {
  const ranges = textRanges(content)
  const textAt = (at: number) =>
    ranges.find(({ start, end }) => start <= at && at < end)
  const pattern = new RegExp(regex.imports)
  const statements: { statement: string; index: number; isText: boolean }[] = []
  let match: RegExpExecArray | null
  while ((match = pattern.exec(content))) {
    const { 0: statement, index } = match
    const text = textAt(index)
    const isText = [...statement.matchAll(/\bimport\b/g)].every((keyword) =>
      textAt(index + keyword.index),
    )
    // ~ This match starts in text and runs on into a real import, so search again after that text.
    if (text && !isText) {
      pattern.lastIndex = text.end
      continue
    }
    statements.push({ statement, index, isText })
  }
  return statements
}

export const typeResolver = async ({
  cwd,
  aliases,
  filepath,
  content,
  declared,
}: {
  cwd: string
  aliases: Record<string, string>
  filepath: string
  content: string
  declared?: Declared
}) => {
  const data = {
    dependencies: [] as string[],
    devDependencies: [] as string[],
    files: [] as string[],
    missing: [] as { from: string; import: string; resolved: string }[],
    transformations: {} as Record<string, any>,
  }

  // ~ A ui file the item names in registryDependencies comes from that registry, so it is not inlined.
  const fromRegistry = (target: string) => {
    const names = declared?.registryDependencies
    return (
      Array.isArray(names) &&
      names.some((name) => target === `components/ui/${name}.tsx`)
    )
  }

  // ~ Such a file needs no local copy, so its import is not a missing one.
  const absentFromRegistry = (current: string) => {
    const file = transformer({
      cwd,
      aliases,
      filepath: `${current}.tsx`,
      declared,
    })
    return fromRegistry(file.target) && file
  }

  for (const { statement, isText } of importStatements(content)) {
    let current = statement
      .match(/['"](.*)['"]/)?.[1]
      .replace(/\/\//g, "/") as string
    let orignal = current

    const isAliased = Object.keys(aliases).some((alias) =>
      current.startsWith(alias.replace(/\.\//g, "").replace(/\.\.\//g, "")),
    )

    if (isAliased || current.startsWith(".")) {
      current = isAliased
        ? await resolveAliasedImport({ cwd, aliases, current })
        : await resolveRelativeImport({ cwd, filepath, current })
      // ~ Skip an import whose target does not exist, so one broken path does not fail the item.
      if (!fs.existsSync(path.resolve(cwd, current))) {
        if (isText) continue
        const absent = absentFromRegistry(current)
        if (absent) {
          data.transformations[orignal] = absent
          continue
        }
        data.missing.push({
          from: filepath,
          import: orignal,
          resolved: current,
        })
        continue
      }
      data.transformations[orignal] = transformer({
        cwd,
        aliases,
        filepath: current,
        declared,
      })
      if (!fromRegistry(data.transformations[orignal].target))
        data.files.push(current)
    } else {
      const packageJsonPath = path.resolve(cwd, "package.json")
      let devDependencies: Record<string, string> = {}
      if (fs.existsSync(packageJsonPath)) {
        const packageJson = JSON.parse(
          await fs.promises.readFile(packageJsonPath, "utf8"),
        )
        devDependencies = { ...packageJson.devDependencies }
      }
      if (current.startsWith("@")) {
        const name = current.split("/").slice(0, 2).join("/")
        if (devDependencies[name]) data.devDependencies.push(name)
        else data.dependencies.push(name)
      } else {
        const name = current.split("/")[0]
        if (devDependencies[name]) data.devDependencies.push(name)
        else data.dependencies.push(name)
      }
    }
  }

  return data
}
