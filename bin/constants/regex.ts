// ~ Only names, braces and comments stand between "import" and its path. It stops at the next "import", so a long file takes no time.
const imports =
  /import\s(?:(?:\{(?:[^{}]|\{[^{}]*\})*\}|\/\/(?:(?!\bimport\b)[^\n])*\n|\/\*(?:(?!\*\/|\bimport\b)[\s\S])*\*\/|(?!\b(?:ex|im)port\b)[^'"`;()/{}])+?from\s+|\s*)['"]([^'"\n]+)['"]/

// ~ "//" opens a comment at the start of a line, and "/*" after a space, a brace or a ";", since "//host" and "./src/*" are paths.
const comment = /^[ \t]*\/\/.*|(?<=^|[\s{;}])\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/

export const regex = {
  // ~ For example code, whose paths are rewritten in a comment too.
  examples: new RegExp(imports, "g"),
  // ~ For a file that is not JS, TS or Markdown, or that does not parse. It steps over a comment.
  imports: new RegExp(`${comment.source}|${imports.source}`, "gm"),
  // ~ For Markdown. It steps over a code fence, and takes the text from an import to the next blank line.
  markdown:
    /^[^`~\n]*(`{3,}|~{3,})[^`\n]*\n[\s\S]*?(?:^[ \t>]*\1|(?![\s\S]))|^import\s(?:\{[^{}]*\}|[\s\S])*?(?=\r?\n[ \t]*\r?\n|(?![\s\S]))/gm,
}
