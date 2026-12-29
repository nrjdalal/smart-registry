# Changelog

## 2.1.0

The imports of a JS or TS file are now read by a parser, [oxc-parser](https://oxc.rs/docs/guide/usage/parser), and no longer by a text pattern. It needs Node 22.12.0 or later, so that is now the lowest version.

### Changes in the output

- The packages and files of an item come from real imports alone. In a JS or TS file that parses, import text in a comment, a string or a template adds none. The path in such text is still rewritten, such as `@/registry/ui/button` to `@/components/ui/button`, if that file exists.
- In any other file, such as `.md`, `.vue`, `.css` or `.json`, and in a JS or TS file that does not parse, an import counts only where a statement can start: at the start of a line, or after `;`, `{`, `}`, `>` or a closed comment. So one in the middle of a string or a sentence adds nothing. One in a code fence of a Markdown file adds nothing either.
- In those files, some import text still counts as real, such as one at the start of a line in a template of several lines, one in a string right after a `;`, `{`, `}` or `>`, such as `"<script>import x from './x'"`, and one at the start of a line in a `/* */` or `<!-- -->` comment that opens after other text on its line. If the file does not exist, the item is now a `missing-import`, where 2.0.1 passes over it.
- In those files, an import is not found if a comment outside its braces holds the word `import`, as in `import a, /* import b */ { c } from "x"`.
- In those files, `/*` right after a `;`, `{` or `}` opens a comment, also in a path such as `{src}/*`, and so does `<!--` right after a `>`. An import between it and the next `*/` or `-->` is not found.
- In a Markdown file, an import is not found below a code fence that never closes, or below one that holds a deeper fence with the same mark. For the second, give the outer fence a longer mark.
- `import foo = require("x")` adds its package or its file to the item, in a JS or TS file that parses.

### Fixes

- In any file, an import is read whatever a comment above it says, including the word `import`. Its package is listed in the item, and a file it imports that does not exist is a `missing-import`.
- In a JS or TS file that parses, a real import is read whatever stands above it or in it: JSX text such as `image/*` or `import things`, a lone backtick, a comment that holds `from "x"`, or `import foo = require("x")`.
- In a JS or TS file that parses, an import with no spaces is read too, such as `import{a}from"b"`.
- A comment such as `// import order` above `"use client"`, `import()` or `export * from "./a"` no longer adds a package or a file by accident, and one with a lone quote no longer stops the item.
- A JS or TS file that does not parse is named in the output, with the reason. Its imports are still read, by the text pattern.

## 2.0.1

### Changes in the output

- An alias for the folder of a whole app or package, such as `"@app/*": ["./app/*"]` or `"@/web/*": ["./apps/web/*"]`, no longer cuts that folder from a path when the alias is inside `@/` or has the name of its folder. With the first one, `app/components/card.tsx` now gets the target `app/components/card.tsx`, the type `registry:file` and the item name `app-card`, where 2.0.0 gives `components/card.tsx`, `registry:component` and `card`. An entry in `registry.json` that extends it needs the new name too.
- In such a folder, an imported file such as `components/ui/button.tsx` is now copied into the item although `button` is in `registryDependencies`, or is a `missing-import` if you have no local copy, and `lib/utils.ts` is copied without `-u` (`--with-utils`) too. To get the result of 2.0.0 there, add an alias outside `@/` with another name for the same folder to `tsconfig.json`, such as `"@acme/app/*": ["./app/*"]`.

### Fixes

- An alias inside `@/`, such as `@/components/*`, or one with the name of its folder, such as `@features/*` on `./features/*`, no longer cuts that folder from a path. The files of an item get the right target, type and import, and an imported file with the target `components/ui/<name>.tsx` is no longer a `missing-import` when `<name>` is in `registryDependencies`. A detected file can get another item name, such as `button` in place of `ui-button`, and an entry in `registry.json` that extends it needs that name too.

## 2.0.0

### Breaking changes

- **The exit code.** A run in which an item fails now exits with `1`, where 1.16.0 exits with `0`. An item with an error is not written, and every other item is still built. A CI step that runs `smart-registry` can turn red on the update. `-r` with nothing to build always exits with `1`: no items in `registry.json`, and no `:root` and `.dark` blocks in `globals.css`.
- **The checks and their flags.** Three checks are errors by default: `invalid-item`, `missing-file` and `missing-import`. Use `-W` to list a check as a warning and still write the item, `-A` to turn it off, and `-D` to make it an error. `npx smart-registry -W all` turns all three into warnings, while an item that cannot be built stays an error. An item with none of its source files left is never written. `--deny-warnings` exits with `1` on a warning too, and `--quiet` lists errors only, while the last line still counts the warnings.
- **Two item types.** An item of the type `registry:example` or `registry:internal` is now an `invalid-item` error, since shadcn's published schema leaves both types out. 1.16.0 builds such an item. `-W invalid-item` writes it with a warning.
- **Node 22.** This is now the lowest version of Node.

### Changes in the output

- A file keeps the `target` that `registry.json` gives it, and an import of that file follows a plain `target` such as `lib/m.json`. In an item with more than one file, a file whose `target` in `registry.json` is `lib/utils.ts`, such as a utils file at `lib/cn.ts`, is left out unless `-u` (`--with-utils`) is set.
- A file that is only imported is no longer copied into the item when its target is `components/ui/<name>.tsx` and `<name>` is in `registryDependencies`, since `shadcn add` installs it from its own registry.
- An import keeps its extension, unless it is a JS or TS one.
- An import of `button` takes `button.tsx`, not `button.test.tsx` or `button.css` beside it.
- A field with no value (`null`) is left out of an item.
- Keys such as `css` and `envVars` come at the end of an item, not at its start.

### Fixes

- An item with more than one file and no `dependencies` is no longer left out of the output.
- An import through a folder with special characters, such as `(create)` or `[slug]`, is found.
- A relative import is found on Windows.
