import fs from "node:fs"
import path from "node:path"
import { importStatements, typeResolver } from "@/utils/resolvers"
import type { Declared } from "@/utils/transformer"

export const dataResolver = async ({
  cwd,
  aliases,
  filepaths,
  resolved,
  declared,
}: {
  cwd: string
  aliases: Record<string, string>
  filepaths: string[]
  resolved?: Set<string>
  declared?: Declared
}) => {
  resolved = resolved ?? new Set<string>()

  const data = {
    dependencies: [] as string[],
    devDependencies: [] as string[],
    files: [] as string[],
    missing: [] as { from: string; import: string; resolved: string }[],
    missingFiles: [] as string[],
    content: {} as Record<string, string>,
  }

  for (const filepath of filepaths) {
    if (resolved.has(filepath)) continue

    resolved.add(filepath)

    // ~ Skip a source file that does not exist, so one broken path does not fail the item.
    if (!fs.existsSync(path.resolve(cwd, filepath))) {
      data.missingFiles.push(filepath)
      continue
    }

    data.files.push(filepath)

    if (!data.content[filepath]) {
      data.content[filepath] = await fs.promises.readFile(
        path.resolve(cwd, filepath),
        "utf8",
      )
    }

    const { dependencies, devDependencies, files, missing, transformations } =
      await typeResolver({
        cwd,
        aliases,
        filepath,
        content: data.content[filepath],
        declared,
      })

    files.forEach((file) => data.files.push(file))
    missing.forEach((entry) => data.missing.push(entry))
    dependencies.forEach((dependency) => data.dependencies.push(dependency))
    devDependencies.forEach((devDependency) =>
      data.devDependencies.push(devDependency),
    )
  }

  for (const filepath of data.files) {
    const { dependencies, devDependencies, files, missing, content } =
      await dataResolver({
        cwd,
        aliases,
        filepaths: [filepath],
        resolved,
        declared,
      })

    if (!data.content[filepath]) {
      data.content[filepath] =
        content[filepath] ||
        (await fs.promises.readFile(path.resolve(cwd, filepath), "utf8"))
    }

    files.forEach((file) => data.files.push(file))
    missing.forEach((entry) => data.missing.push(entry))
    dependencies.forEach((dependency) => data.dependencies.push(dependency))
    devDependencies.forEach((devDependency) =>
      data.devDependencies.push(devDependency),
    )
  }

  data.dependencies = [...new Set(data.dependencies)].sort()
  data.devDependencies = [...new Set(data.devDependencies)].sort()
  data.files = [...new Set(data.files)].sort()

  const seenMissing = new Set<string>()
  data.missing = data.missing.filter((entry) => {
    const key = `${entry.from}|${entry.import}`
    if (seenMissing.has(key)) return false
    seenMissing.add(key)
    return true
  })

  for (const filepath of data.files) {
    const { transformations } = await typeResolver({
      cwd,
      aliases,
      filepath,
      content: data.content[filepath],
      declared,
    })

    const content = data.content[filepath]
    let replaced = ""
    let at = 0
    for (const { statement, index } of importStatements(content)) {
      const match = statement.match(/['"](.*)['"]/)
      replaced += content.slice(at, index)
      replaced +=
        match && transformations[match[1]]
          ? statement.replace(match[1], transformations[match[1]].import)
          : statement
      at = index + statement.length
    }
    data.content[filepath] = replaced + content.slice(at)
  }

  return data
}
