import registryItemSchema from "@/schemas/registry-item.json"
import type { ValidateFunction } from "ajv"
import Ajv from "ajv"

let validateItem: ValidateFunction | null = null

const validateItemSchema = (item: Record<string, any>) => {
  if (!validateItem) {
    const ajv = new Ajv({ allErrors: true, strict: false })
    const itemSchema = { ...(registryItemSchema as Record<string, any>) }
    delete itemSchema.$schema
    validateItem = ajv.compile(itemSchema)
  }
  return validateItem(item)
}

export const schemaProblems = (item: Record<string, any>) => {
  if (validateItemSchema(item)) return []
  // ~ An "if" error only wraps the real one.
  return (validateItem?.errors ?? [])
    .filter(({ keyword }) => keyword !== "if")
    .map(
      ({ instancePath, message, params }) =>
        `${instancePath || "/"} ${message}${params.allowedValues ? `: ${params.allowedValues.join(", ")}` : ""}`,
    )
}
