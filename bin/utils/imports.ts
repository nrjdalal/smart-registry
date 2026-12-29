import { regex } from "@/constants/regex"
import { parseSync } from "oxc-parser"

// ~ The place of a path in its file, without the quotes.
type Place = { start: number; end: number }

// ~ A line for each file that does not parse.
export const unparsed = new Set<string>()

const parse = (filename: string, content: string) => {
  const { errors, module, program } = parseSync(filename, content, {
    // ~ A .js file can hold JSX.
    lang: /\.[cm]?js$/i.test(filename) ? "jsx" : undefined,
  })
  const quoted: Place[] = module.staticImports.map((node) => node.moduleRequest)
  // ~ The parser's list leaves out an import inside "declare module" and import foo = require().
  for (const outer of program.body.flatMap((node) =>
    node.type === "TSModuleDeclaration" ? (node.body?.body ?? []) : [node],
  )) {
    const node =
      outer.type === "ExportNamedDeclaration" ? outer.declaration : outer
    if (node?.type === "ImportDeclaration") quoted.push(node.source)
    if (
      node?.type === "TSImportEqualsDeclaration" &&
      node.moduleReference.type === "TSExternalModuleReference"
    )
      quoted.push(node.moduleReference.expression)
  }
  return {
    error: errors[0]?.message,
    places: quoted.map(({ start, end }) => ({
      start: start + 1,
      end: end - 1,
    })),
  }
}

const match = (pattern: RegExp, content: string): Place[] =>
  [...content.matchAll(pattern)].flatMap(({ 0: text, 1: path, index }) => {
    const end = index + text.length - 1
    return path ? { start: end - path.length, end } : []
  })

const findImports = (filepath: string, content: string) => {
  if (/\.[cm]?[jt]sx?$/i.test(filepath)) {
    const { error, places } = parse(filepath, content)
    if (!error) return places
    unparsed.add(
      `${filepath} does not parse (${error}), so its imports are read as plain text`,
    )
  }
  return match(
    /\.mdx?$/i.test(filepath) ? regex.markdown : regex.imports,
    content,
  )
}

// ~ The path of each import, in the order of the file. Import text that is no import is example code.
export const readImports = (filepath: string, content: string) => {
  const found = new Map<number, Place & { isExample: boolean }>()
  for (const place of match(regex.examples, content))
    found.set(place.start, { ...place, isExample: true })
  for (const place of findImports(filepath, content))
    found.set(place.start, { ...place, isExample: false })
  return (
    [...found.values()]
      // ~ import "" has no path.
      .filter(({ start, end }) => start < end)
      .sort((a, b) => a.start - b.start)
      .map((place) => ({
        ...place,
        path: content.slice(place.start, place.end),
      }))
  )
}
