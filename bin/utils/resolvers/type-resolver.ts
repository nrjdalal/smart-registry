import fs from "node:fs"
import path from "node:path"
import { regex } from "@/constants/regex"
import { listFiles } from "@/utils/files"
import { transformer, type Declared } from "@/utils/transformer"

export const resolveAliasedImport = async ({
  cwd,
  current,
  aliases,
}: {
  cwd: string
  aliases: Record<string, string>
  current: string
}) => {
  current = current.replace(
    new RegExp(
      `^${Object.keys(aliases).find((alias) => current.startsWith(alias.replace(/\.\//g, "").replace(/\.\.\//g, "")))}`,
    ),
    aliases[
      Object.keys(aliases).find((alias) =>
        current.startsWith(alias.replace(/\.\//g, "").replace(/\.\.\//g, "")),
      ) as string
    ],
  )
  current = current.replace(/^\.\//g, "")
  const files = await listFiles({ cwd, patterns: current })
  current =
    files.find((file) => file.startsWith(current + ".")) ||
    files.find((file) => file.startsWith(current + "/index")) ||
    current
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
  current = path.relative(
    cwd,
    path.resolve(cwd, path.dirname(filepath as string), current),
  )
  const files = await listFiles({ cwd, patterns: current })
  current =
    files.find((file) => file.startsWith(current + ".")) ||
    files.find((file) => file.startsWith(current + "/index")) ||
    current
  return current.replace(cwd + "/", "")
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
    missing: [] as { import: string; resolved: string }[],
    transformations: {} as Record<string, any>,
  }

  // ~ A ui file the item names in registryDependencies comes from that registry, so it is not inlined.
  const fromRegistry = (target: string) =>
    declared?.registryDependencies?.some(
      (name) => target === `components/ui/${name}.tsx`,
    )

  let imports: string[] = content.match(regex.imports) || []
  if (!imports.length) return data

  imports = imports.map(
    (statement) =>
      statement.match(/['"](.*)['"]/)?.[1].replace(/\/\//g, "/") as string,
  )

  for (let current of imports) {
    let orignal = current

    const isAliased = Object.keys(aliases).some((alias) =>
      current.startsWith(alias.replace(/\.\//g, "").replace(/\.\.\//g, "")),
    )

    if (isAliased) {
      current = await resolveAliasedImport({ cwd, aliases, current })
      // ~ Skip an aliased import whose target does not exist, so one broken path does not fail the item.
      if (!fs.existsSync(path.resolve(cwd, current))) {
        data.missing.push({ import: orignal, resolved: current })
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
        data.missing.push({ import: orignal, resolved: current })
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
