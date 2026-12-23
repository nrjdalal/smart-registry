export const checks = [
  "invalid-item",
  "missing-file",
  "missing-import",
] as const

export type Check = (typeof checks)[number]

const flags: Record<string, "allow" | "error" | "warning"> = {
  allow: "allow",
  deny: "error",
  warn: "warning",
}

// ~ Every check is an error until a flag says otherwise, and a later flag wins over an earlier one.
export const readLevels = (
  tokens: { kind: string; name?: string; value?: string | boolean }[],
) => {
  const levels = Object.fromEntries(
    checks.map((check) => [check, "error"]),
  ) as Record<Check, "allow" | "error" | "warning">

  for (const { name = "", value } of tokens) {
    if (!flags[name]) continue
    const named = checks.filter((check) => value === "all" || value === check)
    if (!named.length) {
      throw new Error(
        `Unknown check "${value}" in --${name}. Use one of: ${["all", ...checks].join(", ")}`,
      )
    }
    named.forEach((check) => (levels[check] = flags[name]))
  }

  return levels
}
