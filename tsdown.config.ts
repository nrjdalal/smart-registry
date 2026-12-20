import { defineConfig } from "tsdown"

export default defineConfig({
  clean: true,
  entry: {
    "bin/index": "bin/index.ts",
  },
  fixedExtension: false,
  format: ["esm"],
  minify: true,
  outDir: "dist",
})
