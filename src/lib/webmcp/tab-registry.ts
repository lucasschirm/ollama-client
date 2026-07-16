import { sanitizeWebMcpToolName } from "./tool-naming"
import type { WebMcpToolDescriptor } from "./types"

/**
 * In-memory, per-tab registry of WebMCP tools announced by content scripts.
 * Lives in the background service worker; wiped on MV3 worker restart (the
 * tool source rehydrates by re-asking the active tab — see webmcp-tool-source).
 */

export interface WebMcpRegisteredPageTool {
  /** Sanitized, "webmcp_"-prefixed name exposed to the model. */
  toolName: string
  /** Original page-declared name, used when calling back into the page. */
  pageName: string
  description: string
  inputSchema?: Record<string, unknown>
}

export interface WebMcpTabEntry {
  tabId: number
  url: string
  origin: string
  tools: WebMcpRegisteredPageTool[]
  updatedAt: number
}

const MAX_TOOLS_PER_TAB = 32
const MAX_DESCRIPTION_LENGTH = 1_000

const entries = new Map<number, WebMcpTabEntry>()
const changeListeners = new Set<() => void>()

const emitChange = () => {
  for (const listener of changeListeners) listener()
}

export const onWebMcpRegistryChange = (listener: () => void): (() => void) => {
  changeListeners.add(listener)
  return () => changeListeners.delete(listener)
}

export const setWebMcpTabTools = (
  tabId: number,
  url: string,
  tools: WebMcpToolDescriptor[]
): WebMcpTabEntry => {
  let origin = url
  try {
    origin = new URL(url).origin
  } catch {
    // keep the raw url as the attribution label
  }
  const taken = new Set<string>()
  const normalized: WebMcpRegisteredPageTool[] = []
  for (const tool of tools) {
    if (normalized.length >= MAX_TOOLS_PER_TAB) break
    if (!tool || typeof tool.name !== "string" || tool.name.length === 0) {
      continue
    }
    const toolName = sanitizeWebMcpToolName(tool.name, taken)
    taken.add(toolName)
    normalized.push({
      toolName,
      pageName: tool.name,
      description: (typeof tool.description === "string"
        ? tool.description
        : ""
      ).slice(0, MAX_DESCRIPTION_LENGTH),
      inputSchema:
        tool.inputSchema && typeof tool.inputSchema === "object"
          ? tool.inputSchema
          : undefined
    })
  }
  const entry: WebMcpTabEntry = {
    tabId,
    url,
    origin,
    tools: normalized,
    updatedAt: Date.now()
  }
  entries.set(tabId, entry)
  emitChange()
  return entry
}

export const clearWebMcpTab = (tabId: number): void => {
  if (entries.delete(tabId)) emitChange()
}

export const getWebMcpTabEntry = (tabId: number): WebMcpTabEntry | undefined =>
  entries.get(tabId)

export const getAllWebMcpTabEntries = (): WebMcpTabEntry[] => [
  ...entries.values()
]

export const resetWebMcpTabRegistryForTests = (): void => {
  entries.clear()
  changeListeners.clear()
}
