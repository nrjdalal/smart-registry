import fs from "node:fs"
import path from "node:path"
import { regex } from "@/constants/regex"
import { listFiles } from "@/utils/files"
import { transformer, type Declared } from "@/utils/transformer"
import { escapePath } from "tinyglobby"

// ~ Prefer the file of that very name, so "button" is button.tsx and not button.test.tsx.
const pickFile = (files: string[], current: string) => {
  const named = (name: string) =>
    files.find((file) => file.replace(/\.[^/.]+$/, "") === name)
  return (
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
  if (alias && current.startsWith(alias)) {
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

// ~ Import text in a comment, a string or a template literal is not an import of the file.
const isText = (content: string, index: number, statement: string) => {
  const keyword = statement
    .replace(/['"][^'"]+['"]$/, "")
    .search(/\bimport\b(?![\s\S]*\bimport\b)/)
  const before = content.slice(0, index + keyword)
  const startsStatement = /(^|\n|;|\*\/)[^\S\n]*$/.test(before)
  const inComment = before.lastIndexOf("/*") > before.lastIndexOf("*/")
  const inTemplate = (before.match(/(?<!\\)`/g)?.length ?? 0) % 2 === 1
  return !startsStatement || inComment || inTemplate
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
  const fromRegistry = (target: string) =>
    declared?.registryDependencies?.some(
      (name) => target === `components/ui/${name}.tsx`,
    )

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

  for (const { 0: statement, index } of content.matchAll(regex.imports)) {
    let current = statement
      .match(/['"](.*)['"]/)?.[1]
      .replace(/\/\//g, "/") as string
    let orignal = current

    const isAliased = Object.keys(aliases).some((alias) =>
      current.startsWith(alias.replace(/\.\//g, "").replace(/\.\.\//g, "")),
    )

    if (isAliased) {
      current = await resolveAliasedImport({ cwd, aliases, current })
      // ~ Skip an aliased import whose target does not exist, so one broken path does not fail the item.
      if (!fs.existsSync(path.resolve(cwd, current))) {
        if (isText(content, index, statement)) continue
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
    } else if (current.startsWith(".")) {
      current = await resolveRelativeImport({ cwd, filepath, current })
      // ~ Skip a relative import whose target does not exist, so one broken path does not fail the item.
      if (!fs.existsSync(path.resolve(cwd, current))) {
        if (isText(content, index, statement)) continue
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
