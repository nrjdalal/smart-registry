# Smart Registry

Drop-in replacement for `shadcn build`, generate non-error prone registry with automatic detection of dependencies and files.

[![Twitter](https://img.shields.io/twitter/follow/nrjdalal_dev?label=%40nrjdalal_dev)](https://twitter.com/nrjdalal_dev)
[![npm](https://img.shields.io/npm/v/smart-registry?color=red&logo=npm)](https://www.npmjs.com/package/smart-registry)
[![npm](https://img.shields.io/npm/dt/smart-registry?color=red&logo=npm)](https://www.npmjs.com/package/smart-registry)
[![GitHub](https://img.shields.io/github/stars/nrjdalal/smart-registry?color=blue)](https://github.com/nrjdalal/smart-registry)

A `zero-configuration` (no registry.json required), [shadcn add](https://ui.shadcn.com/docs/cli#add) / [open in v0](https://ui.shadcn.com/docs/registry/open-in-v0) compatible registry builder. With amazing visual feedback like how many dependencies and files are being added to a file/component and much more.

> The best configuration is no configuration. Focus on developing building blocks, components, pages, etc rather than spending time configuring the registry.

<img width="800" alt="Demo Image" src="https://github.com/user-attachments/assets/3e1e5bd4-1e3e-4aab-924f-70e1d68519ab" />

## What is Zero-Configuration?

Simplify your `registry.json` by removing properties like `dependencies`, `devDependencies`, `registryDependencies`, and `files`.

If you don't need to add custom properties or extend default ones, you can even delete the `registry.json` file entirely.

```diff
{
  "items": [
    {
      "name": "dialog",
      "type": "registry:ui",
-      "registryDependencies": [
-        "button"
-      ],
-      "dependencies": [
-        "@radix-ui/react-dialog"
-      ],
-      "files": [
-        {
-          "path": "registry/default/ui/dialog.tsx",
-          "type": "registry:ui"
-        }
-      ]
-    }
  ]
}
```

Or delete the `registry.json` file entirely. No changes will be made to the generated `public/r/dialog.json` file. Smart, right?

```bash
rm registry.json && npx smart-registry
```

<details><summary>Generated public/r/dialog.json</summary><br/>

```json
{
  "$schema": "https://ui.shadcn.com/schema/registry-item.json",
  "name": "dialog",
  "type": "registry:ui",
  "dependencies": ["@radix-ui/react-dialog"],
  "files": [
    {
      "type": "registry:ui",
      "target": "components/ui/button.tsx",
      "content": "...",
      "path": "registry/default/ui/button.tsx"
    },
    {
      "type": "registry:ui",
      "target": "components/ui/dialog.tsx",
      "content": "...",
      "path": "registry/default/ui/dialog.tsx"
    },
    {
      "type": "registry:lib",
      "target": "lib/utils.ts",
      "content": "...",
      "path": "registry/default/lib/utils.ts"
    }
  ]
}
```

</details>

<br/>

Manual maintenance of `registry.json` files can lead to errors due to missing dependencies or files, or wrongful addition of unnecessary ones. `Smart Registry` reduces these risks by automating the detection and generation of the all-in-one `r/registry.json` and `r/<registry-item>.json` entries, making registry management more efficient.

## Table of Contents

- [Usage](#usage)
  - [Automatic Detection](#automatic-detection)
  - [Advanced Usage](#advanced-usage)
  - [Errors and Warnings](#errors-and-warnings)
- [How it Works](#how-it-works)
- [Extending Properties](#extending-properties)
  - [With Zero-Configuration](#with-zero-configuration)
  - [Add Custom Properties](#add-custom-properties)
  - [Additional Files to Include](#additional-files-to-include)
  - [External Registry Dependencies](#external-registry-dependencies)
  - [Specify Dependency Version](#specify-dependency-version)
- [Directory Structure](#directory-structure)
  - [For `registry` Directory](#for-registry-directory)
  - [For `registry` Directory with Multiple Registries](#for-registry-directory-with-multiple-registries)
  - [For `components` Directory](#for-components-directory)
  - [For `components` Directory with Multiple Registries](#for-components-directory-with-multiple-registries)

## Usage

### Automatic Detection

If your project contains a `registry`, `components`, or `src/components` directory, `Smart Registry` will automatically detect and generate the necessary registry files.

For more details, refer to the [directory structure](#directory-structure) section.

```bash
npx smart-registry
```

Yeah, that's it! You don't need to do anything else (not even registry.json). `Smart Registry` has the word `smart` in it for a reason.

### Advanced Usage

If you want, you can customize the output directory, working directory, and provide additional files or directories to build the registry from.

```plaintext
Version:
  smart-registry@0.17.2

Usage:
  $ smart-registry [files/directories] ... [options]

Arguments:
  files/directories       files or directories to extend the registry (optional)

Options:
  -o, --output <path>     destination directory for json files (default: "./public/r")
  -c, --cwd <cwd>         the working directory (default: "./")
  -i, --ignore <pattern>  ignore files matching the pattern (default: none)
  -u, --with-utils        include @/lib/utils in the registry items if exists (default: false)
  -v, --version           display version
  -h, --help              display help

With disabled automatic detection:
  -p, --patterns-only     generate registry items for only given files/directories (default: false)
  -r, --registry-only     generate registry items for only given registry.json (default: false)

Checks:
  invalid-item            a built item that does not match the shadcn schema
  missing-file            a source file named in registry.json that does not exist
  missing-import          an import whose target does not exist

Each check is an error by default: the item is not written and the exit code is 1.
Name one check or "all", flags are read from left to right:
  -W, --warn <name>       list it as a warning and still write the item
  -A, --allow <name>      turn it off and still write the item
  -D, --deny <name>       make it an error
  --deny-warnings         exit 1 on a warning too
  --quiet                 list errors only

Codemods:
  --codemod-radix         migrate to unify "@radix-ui/react-*" imports to "radix-ui"

Cleanup:
  --remove-prefix         remove given prefix from the registry item names (default: none)

Author:
  Neeraj Dalal <admin@nrjdalal.com> (https://nrjdalal.com)
```

e.g. to generate the registry in the `json` directory from some file and directory at the working directory (`apps/www`).

```bash
npx smart-registry path/to/file.ext path/to/directory ... --output json --cwd apps/www
```

- `cwd` is useful when working with monorepos or multiple projects.

### Errors and Warnings

One broken item does not stop the build. Every other item is still built, every problem is listed, and the last line counts them. The exit code is `1` on any error, and an item with an error is not written. If you come from 1.x, read the [changelog](CHANGELOG.md) first.

| Problem                                                                      | Default | Warn, and still write the item | Turn off            |
| ---------------------------------------------------------------------------- | ------- | ------------------------------ | ------------------- |
| `invalid-item`: a built item does not match the shadcn schema                | error   | `-W invalid-item`              | `-A invalid-item`   |
| `missing-file`: a source file named in `registry.json` does not exist        | error   | `-W missing-file`              | `-A missing-file`   |
| `missing-import`: an import's target does not exist (the import stays as is) | error   | `-W missing-import`            | `-A missing-import` |
| an item that cannot be built                                                 | error   |                                |                     |

Use `all` for every check: `npx smart-registry -W all`. Flags are read from left to right, so `-W all -D missing-import` leaves only `missing-import` an error. An item with none of its source files left is never written. `--deny-warnings` exits `1` on a warning too, and `--quiet` lists errors only, while the last line still counts the warnings.

An item with no `name` cannot be built, so it is an error whatever the flags.

A JS or TS file that does not parse is named in the output, but that is not counted as a warning. Its imports are read as plain text, so check them.

If an item imports a generated file, generate that file before you run `smart-registry`, or pass `-W missing-import`.

## How it Works

Let's take the following directory structure to understand how `Smart Registry` works.

```plaintext
registry/
└── default/
    ├── lib/
    │   └── utils.ts
    └── ui/
        ├── button.tsx
        └── dialog.tsx
```

1. `Smart Registry` will scan the `registry` directory and its sub-directories to find all the files (if no `registry` directory is found, it will scan the `components` or `src/components` directory).
2. For each file, it will generate a `<registry-item>.json` file by reading the file's content and extracting the imports for registry dependencies, dependencies, and files recursively. In a JS or TS file that parses, import text in a comment, a string or a template adds nothing to the item, but its path is rewritten too, if the file at that path exists. The same holds for a code fence in a `.md` or `.mdx` file. In each file that is not JS or TS, such as `.vue`, or in a JS or TS file that does not parse, some import text still counts as real, such as an import at the start of a line in a template of several lines. The [changelog](CHANGELOG.md) lists the usual kinds.
3. It will then generate a `registry.json` file by combining all the `<registry-item>.json` files with all the properties required for `shadcn add` or `open in v0`.

```plaintext
public/
└── r/
    ├── button.json
    ├── dialog.json
    ├── registry.json
    └── utils.json
```

## Extending Properties

You can add/extend the generated `public/r/registry.json` and `public/r/<registry-item>.json` files by creating a `registry.json` file in the root of your project. The properties in this file will be merged with the generated properties.

A file's declared `target` is kept, and an import of that file follows it when the target is a plain path such as `lib/m.json`; a target starting with `~` or `@` keeps the guessed import. A leading `src/` is dropped from that import, since `@/` already points into `src/` in an app that has one. An import keeps a `.json` or `.css` extension and drops only a JS or TS one. A utils file that is still imported as `@/lib/utils` is left out of a multi-file item unless `--with-utils` is set.

We will consider the dialog component with the following directory structure to demonstrate the extension of properties.

```plaintext
registry/
└── default/
    ├── lib/
    │   └── utils.ts
    └── ui/
        └── dialog.tsx
```

### With Zero-Configuration

<details><summary>Generated public/r/dialog.json</summary><br/>

```diff
{
  "$schema": "https://ui.shadcn.com/schema/registry-item.json",
  "name": "dialog",
  "type": "registry:ui",
  "dependencies": ["@radix-ui/react-dialog"],
  "files": [
    {
      "type": "registry:ui",
      "target": "components/ui/dialog.tsx",
      "content": "...",
      "path": "registry/default/ui/dialog.tsx"
    },
    {
      "type": "registry:lib",
      "target": "lib/utils.ts",
      "content": "...",
      "path": "registry/default/lib/utils.ts"
    }
  ]
}
```

</details>

### Add Custom Properties

```diff
{
  "items": [
    {
      "name": "dialog",
      "type": "registry:ui",
+      "meta": {
+        "tags": ["dialog", "modal"]
+      }
    }
  ]
}
```

<details><summary>Generated public/r/dialog.json</summary><br/>

```diff
{
  "$schema": "https://ui.shadcn.com/schema/registry-item.json",
  "name": "dialog",
  "type": "registry:ui",
  "dependencies": ["@radix-ui/react-dialog"],
  "files": [
    {
      "type": "registry:ui",
      "target": "components/ui/dialog.tsx",
      "content": "...",
      "path": "registry/default/ui/dialog.tsx"
    },
    {
      "type": "registry:lib",
      "target": "lib/utils.ts",
      "content": "...",
      "path": "registry/default/lib/utils.ts"
    }
  ],
+  "meta": {
+    "tags": ["dialog", "modal"]
+  }
}
```

</details>

### Additional Files to Include

```diff
{
  "items": [
    {
      "name": "dialog",
      "type": "registry:ui",
+      "files": [
+        {
+          "type": "registry:ui",
+          "path": "registry/default/ui/button.tsx"
+        }
+      ]
    }
  ]
}
```

<details><summary>Generated public/r/dialog.json</summary><br/>

```diff
{
  "$schema": "https://ui.shadcn.com/schema/registry-item.json",
  "name": "dialog",
  "type": "registry:ui",
  "dependencies": ["@radix-ui/react-dialog"],
  "files": [
+    {
+      "type": "registry:ui",
+      "target": "components/ui/button.tsx",
+      "content": "...",
+      "path": "registry/default/ui/button.tsx"
+    },
    {
      "type": "registry:ui",
      "target": "components/ui/dialog.tsx",
      "content": "...",
      "path": "registry/default/ui/dialog.tsx"
    },
    {
      "type": "registry:lib",
      "target": "lib/utils.ts",
      "content": "...",
      "path": "registry/default/lib/utils.ts"
    }
  ]
}
```

</details>

### External Registry Dependencies

```diff
{
  "items": [
    {
      "name": "dialog",
      "type": "registry:ui",
+      "registryDependencies": ["button"]
    }
  ]
}
```

A file that is only imported is not copied into the item when its target is `components/ui/<name>.tsx` and `<name>` is in `registryDependencies`. Its own imports and packages are not read; `shadcn add` installs it from that registry. You need no local copy of it.

<details><summary>Generated public/r/dialog.json</summary><br/>

```diff
{
  "$schema": "https://ui.shadcn.com/schema/registry-item.json",
  "name": "dialog",
  "type": "registry:ui",
  "dependencies": ["@radix-ui/react-dialog"],
  "files": [
    {
      "type": "registry:ui",
      "target": "components/ui/dialog.tsx",
      "content": "...",
      "path": "registry/default/ui/dialog.tsx"
    },
    {
      "type": "registry:lib",
      "target": "lib/utils.ts",
      "content": "...",
      "path": "registry/default/lib/utils.ts"
    }
  ],
+  "registryDependencies": ["button"]
}
```

</details>

### Specify Dependency Version

Note: Only add the dependency that you want to specify the version for. The rest of the dependencies will be automatically added.

```diff
{
  "items": [
    {
      "name": "dialog",
      "type": "registry:ui",
+      "dependencies": ["@radix-ui/react-dialog@1.0.0"]
    }
  ]
}
```

<details><summary>Generated public/r/dialog.json</summary><br/>

```diff
{
  "$schema": "https://ui.shadcn.com/schema/registry-item.json",
  "name": "dialog",
  "type": "registry:ui",
-  "dependencies": ["@radix-ui/react-dialog"],
+  "dependencies": ["@radix-ui/react-dialog@1.0.0"],
  "files": [
    {
      "type": "registry:ui",
      "target": "components/ui/dialog.tsx",
      "content": "...",
      "path": "registry/default/ui/dialog.tsx"
    },
    {
      "type": "registry:lib",
      "target": "lib/utils.ts",
      "content": "...",
      "path": "registry/default/lib/utils.ts"
    }
  ]
}
```

</details>

## Directory Structure

### For `registry` Directory

- Use direct name for default registry.

```plaintext
registry/
├── blocks/
│   └── toasty.tsx
├── components/
│   └── toaster.tsx
├── hooks/
│   └── use-toast.ts
├── lib/
│   └── utils.ts
└── ui/
    └── toast.tsx
```

- Or use `default` sub-directory for default registry.

```plaintext
registry/
└── default/
    ├── blocks/
    │   └── toasty.tsx
    ├── components/
    │   └── toaster.tsx
    ├── hooks/
    │   └── use-toast.ts
    ├── lib/
    │   └── utils.ts
    └── ui/
        └── toast.tsx
```

Both generate the following items in `public/r` directory.

```plaintext
public/
└── r/
    ├── toasty.json     name: toasty     target: blocks/toasty.tsx
    ├── component.json  name: toaster    target: components/toaster.tsx
    ├── use-toast.json  name: use-toast  target: hooks/use-toast.ts
    ├── utils.json      name: utils      target: lib/utils.ts
    └── toast.json      name: toast      target: components/ui/toast.tsx
```

### For `registry` Directory with Multiple Registries

- Use `<registry-name>` sub-directory for named registry.

```plaintext
registry/
├── default/
└── new-york/
    ├── blocks/
    │   └── toasty.tsx
    ├── components/
    │   └── toaster.tsx
    ├── hooks/
    │   └── use-toast.ts
    ├── lib/
    │   └── utils.ts
    └── ui/
        └── toast.tsx
```

Generates the following items in `public/r` directory.

```plaintext
public/
└── r/
    ├── registry.json
    └── new-york/
        ├── toasty.json     name: new-york-toasty     target: blocks/new-york/toasty.tsx
        ├── toaster.json    name: new-york-toaster    target: components/new-york/toaster.tsx
        ├── use-toast.json  name: new-york-use-toast  target: hooks/new-york/use-toast.ts
        ├── utils.json      name: new-york-utils      target: lib/new-york/utils.ts
        └── toast.json      name: new-york-toast      target: components/ui/new-york/toast.tsx
```

### For `components` Directory

- Use direct name for default registry.

```plaintext
blocks/
└── toasty.tsx
components/
├── ui/
│   └── dialog.tsx
└── toaster.tsx
hooks/
└── use-toast.ts
lib/
└── utils.ts
```

Generates the following items in `public/r` directory.

```plaintext
public/
└── r/
    ├── registry.json
    ├── toasty.json     name: toasty     target: blocks/toasty.tsx
    ├── component.json  name: toaster    target: components/toaster.tsx
    ├── use-toast.json  name: use-toast  target: hooks/use-toast.ts
    ├── utils.json      name: utils      target: lib/utils.ts
    └── toast.json      name: toast      target: components/ui/toast.tsx
```

### For `components` Directory with Multiple Registries

- Use `<registry-name>` sub-directory for named registry.

```plaintext
blocks/
└── new-york/
    └── toasty.tsx
components/
├── new-york/
│   └── toaster.tsx
└── ui/
    └── new-york/
        └── toast.tsx
hooks/
└── new-york/
    └── use-toast.ts
lib/
└── new-york/
    └── utils.ts
```

Generates the following items in `public/r` directory.

```plaintext
public/
└── r/
    ├── registry.json
    └── new-york/
        ├── toasty.json     name: new-york-toasty     target: blocks/new-york/toasty.tsx
        ├── toaster.json    name: new-york-toaster    target: components/new-york/toaster.tsx
        ├── use-toast.json  name: new-york-use-toast  target: hooks/new-york/use-toast.ts
        ├── utils.json      name: new-york-utils      target: lib/new-york/utils.ts
        └── toast.json      name: new-york-toast      target: components/ui/new-york/toast.tsx
```
