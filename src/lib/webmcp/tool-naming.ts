import type { ToolParameterSchema } from "@/lib/tools/types"
import type { WebMcpCallResultPayload } from "./types"

export const WEBMCP_TOOL_PREFIX = "webmcp_"

// Must stay in sync with TOOL_NAME_PATTERN in src/lib/tools/tool-registry.ts.
const MAX_TOOL_NAME_LENGTH = 64

/**
 * Map an arbitrary page-declared tool name onto the registry's
 * /^[a-zA-Z0-9_-]{1,64}$/ contract, namespaced so page tools can never
 * shadow internal tools. `taken` holds names already assigned for this tab.
 */
export const sanitizeWebMcpToolName = (
  pageName: string,
  taken: ReadonlySet<string>
): string => {
  const cleaned =
    pageName
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .replace(/_{2,}/g, "_")
      .replace(/^_+|_+$/g, "") || "tool"
  const base = `${WEBMCP_TOOL_PREFIX}${cleaned}`.slice(0, MAX_TOOL_NAME_LENGTH)
  if (!taken.has(base)) return base
  for (let i = 2; ; i++) {
    const suffix = `_${i}`
    const candidate = `${base.slice(0, MAX_TOOL_NAME_LENGTH - suffix.length)}${suffix}`
    if (!taken.has(candidate)) return candidate
  }
}

/** Coerce a page-declared JSON schema into the ToolParameterSchema contract. */
export const normalizeWebMcpInputSchema = (
  schema: unknown
): ToolParameterSchema => {
  if (schema && typeof schema === "object" && !Array.isArray(schema)) {
    const record = schema as Record<string, unknown>
    if (record.type === "object") {
      const required = Array.isArray(record.required)
        ? record.required.filter((x): x is string => typeof x === "string")
        : undefined
      return {
        type: "object",
        properties:
          record.properties && typeof record.properties === "object"
            ? (record.properties as Record<string, unknown>)
            : {},
        ...(required && required.length > 0 ? { required } : {})
      }
    }
  }
  return { type: "object", properties: {} }
}

/**
 * Flatten a WebMCP CallToolResult ({ content: [{type,text}...],
 * structuredContent?, isError? }) — or anything else a page returns — into
 * the single-string ToolResult shape the tool loop consumes.
 */
export const flattenCallToolResult = (
  raw: unknown
): WebMcpCallResultPayload => {
  if (raw === null || raw === undefined) return { content: "", isError: false }
  if (typeof raw === "string") return { content: raw, isError: false }
  const record = raw as {
    content?: unknown
    structuredContent?: unknown
    isError?: unknown
  }
  const parts: string[] = []
  if (Array.isArray(record.content)) {
    for (const part of record.content) {
      if (!part || typeof part !== "object") continue
      const typed = part as { type?: unknown; text?: unknown }
      if (typed.type === "text" && typeof typed.text === "string") {
        parts.push(typed.text)
      } else {
        parts.push(`[${String(typed.type ?? "unknown")} content]`)
      }
    }
  }
  if (record.structuredContent !== undefined) {
    try {
      parts.push(JSON.stringify(record.structuredContent))
    } catch {
      // circular structuredContent — skip it, the text parts still stand
    }
  }
  if (parts.length === 0) {
    try {
      parts.push(JSON.stringify(raw))
    } catch {
      parts.push(String(raw))
    }
  }
  return { content: parts.join("\n"), isError: record.isError === true }
}
