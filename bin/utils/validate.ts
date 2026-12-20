import registryItemSchema from "@/schemas/registry-item.json"
import registrySchema from "@/schemas/registry.json"
import Ajv from "ajv"

const REGISTRY_ITEM_URL = "https://ui.shadcn.com/schema/registry-item.json"

const stripSchema = (schema: Record<string, any>) => {
  const copy = { ...schema }
  delete copy.$schema
  return copy
}

export const validateRegistry = (registry: Record<string, any>) => {
  const warnings: string[] = []

  const ajv = new Ajv({ allErrors: true, strict: false })
  const itemSchema = stripSchema(registryItemSchema as Record<string, any>)
  const registryJsonSchema = stripSchema(registrySchema as Record<string, any>)

  ajv.addSchema(itemSchema, REGISTRY_ITEM_URL)

  const validateItem = ajv.compile(itemSchema)
  const validateRegistryJson = ajv.compile(registryJsonSchema)

  if (!validateRegistryJson(registry)) {
    for (const error of validateRegistryJson.errors ?? []) {
      warnings.push(
        `registry.json: ${error.instancePath || "/"} ${error.message}`,
      )
    }
  }

  for (const item of registry.items ?? []) {
    if (!validateItem(item)) {
      for (const error of validateItem.errors ?? []) {
        warnings.push(
          `item "${item.name ?? "?"}": ${error.instancePath || "/"} ${error.message}`,
        )
      }
    }
  }

  return warnings
}
