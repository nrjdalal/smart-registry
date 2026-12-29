// ~ The word can follow a line break written as "\n" in a string.
const word = /(?<=\b|\\[nrt])/.source

// ~ Only names, braces and comments stand between "import" and its path. It stops at the next "import", so a long file takes no time.
const statement = (name: string) =>
  String.raw`${word}import\s(?:(?:\{(?:${name}|\{[^{}]*\})*\}|//(?:(?!${word}import\b)[^\n])*\n|/\*(?:(?!\*/|${word}import\b)[\s\S])*\*/|(?!${word}(?:ex|im)port\b|\n\s*\n)[^'"\x60;()/{}])+?from\s+|\s*)['"]([^'"\n]+)['"]`

// ~ Between the braces of an import, a comment is one piece, since it can hold a lone brace.
const names = String.raw`[^{}/]|//[^\n]*\n|/\*(?:(?!\*/)[\s\S])*\*/`

// ~ A comment opens at the start of a line, "/*" after a ";", a brace or a comment too, and "<!--" after a tag. In prose and paths, such as "//host" or "under /*", it is text.
const comment =
  /^[ \t]*\/\/.*|\/\*(?<=(?:^|[;{}]|\*\/)\s*\/\*)[\s\S]*?\*\/|<!--(?<=(?:^|>)\s*<!--)[\s\S]*?-->/
    .source

// ~ The places where a statement can start, so an import in the middle of a string is none. "@" is for a stylesheet, "#" for GraphQL.
const start = /(?=import\s)(?<=(?:^|[;{}>]|\*\/)\s*(?:@|#\s*)?)/.source

const imports = `${comment}|${start}${statement(names)}`

// ~ A code fence of Markdown opens after spaces, ">" or a list mark, and closes on a line of its own. Group 1 is the path of an import, so its mark is group 2.
const fence = String.raw`^(?:[ \t>]|(?:[-*+]|\d+[.)])(?=[ \t]))*(\x60{3,}(?=[^\x60\n]*$)|~{3,}).*[\s\S]*?(?:^[ \t>]*\2[\x60~]*[ \t]*$|(?![\s\S]))`

export const regex = {
  // ~ For example code, whose paths are rewritten in a comment and a string too.
  examples: new RegExp(statement("[^{}]"), "g"),
  // ~ For a file that is not JS or TS, or that does not parse.
  imports: new RegExp(imports, "gm"),
  markdown: new RegExp(`${imports}|${fence}`, "gm"),
}
