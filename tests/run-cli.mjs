import { execFileSync, spawn } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, "..")
const cli = path.join(repo, "dist", "bin", "index.js")

// ~ Users run the CLI on Node, and process.execPath is Bun here, so "node" goes by name. Its version is in the log.
console.log("node", execFileSync("node", ["--version"], { encoding: "utf8" }))

export const runCli = (args, opts = {}) =>
  new Promise((resolve) => {
    const child = spawn("node", [cli, ...args], {
      cwd: opts.cwd ?? repo,
      stdio: ["ignore", "pipe", "pipe"],
    })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (d) => (stdout += d))
    child.stderr.on("data", (d) => (stderr += d))
    child.on("close", (code) => resolve({ code, stdout, stderr }))
  })
