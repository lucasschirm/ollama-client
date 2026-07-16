import { browser } from "@/lib/browser-api"
import {
  callWebMcpToolInTab,
  listWebMcpToolsInTab
} from "@/lib/webmcp/call-page-tool"
import { isWebMcpEnabled } from "@/lib/webmcp/settings"
import {
  getAllWebMcpTabEntries,
  getWebMcpTabEntry,
  setWebMcpTabTools,
  type WebMcpRegisteredPageTool,
  type WebMcpTabEntry
} from "@/lib/webmcp/tab-registry"
import { normalizeWebMcpInputSchema } from "@/lib/webmcp/tool-naming"
import type { ToolDefinition, ToolResult, ToolSource } from "../types"

/**
 * Page-provided tools (WebMCP / navigator.modelContext). Fully dynamic:
 * listTools() reflects the *currently active tab* at each turn, so a tab
 * switch or navigation changes the offered set with no cached leftovers
 * (the tab lifecycle invalidates the ToolRegistry cache on every change).
 *
 * Every definition is risk:"high" — page-declared code runs on the user's
 * open page, so each call crosses the interactive approval boundary.
 */

const CALL_TIMEOUT_MS = 20_000

const getActiveTab = async (): Promise<
  { id?: number; url?: string } | undefined
> => {
  const [tab] = await browser.tabs.query({
    active: true,
    lastFocusedWindow: true
  })
  return tab
}

const toDefinition = (
  tool: WebMcpRegisteredPageTool,
  entry: WebMcpTabEntry
): ToolDefinition => ({
  name: tool.toolName,
  description:
    `[WebMCP tool provided by ${entry.origin}] ${tool.description}`.trim(),
  parameters: normalizeWebMcpInputSchema(tool.inputSchema),
  displayNameKey: "chat.reasoning.trace.webmcp",
  category: "external",
  risk: "high",
  requires: ["tabs"],
  cacheable: false,
  runtime: { timeoutMs: CALL_TIMEOUT_MS },
  origin: entry.origin
})

interface LocatedTool {
  tabId: number
  pageName: string
}

const findInEntry = (
  entry: WebMcpTabEntry | undefined,
  toolName: string
): LocatedTool | undefined => {
  const match = entry?.tools.find((t) => t.toolName === toolName)
  return entry && match
    ? { tabId: entry.tabId, pageName: match.pageName }
    : undefined
}

const locateTool = async (
  toolName: string
): Promise<LocatedTool | undefined> => {
  const activeTab = await getActiveTab()
  const fromActive = findInEntry(
    activeTab?.id !== undefined ? getWebMcpTabEntry(activeTab.id) : undefined,
    toolName
  )
  if (fromActive) return fromActive
  for (const entry of getAllWebMcpTabEntries()) {
    const located = findInEntry(entry, toolName)
    if (located) return located
  }
  // An MV3 worker restart wipes the in-memory registry while a resumed tool
  // loop may still hold this tool name — ask the active tab to re-announce.
  if (activeTab?.id !== undefined && activeTab.url) {
    const tools = await listWebMcpToolsInTab(activeTab.id)
    if (tools) {
      const entry = setWebMcpTabTools(activeTab.id, activeTab.url, tools)
      return findInEntry(entry, toolName)
    }
  }
  return undefined
}

export const createWebMcpToolSource = (): ToolSource => ({
  id: "webmcp",
  listTools: async () => {
    if (!(await isWebMcpEnabled())) return []
    const tab = await getActiveTab()
    if (tab?.id === undefined) return []
    const entry = getWebMcpTabEntry(tab.id)
    if (!entry || entry.tools.length === 0) return []
    return entry.tools.map((tool) => toDefinition(tool, entry))
  },
  callTool: async (name, args, _ctx): Promise<ToolResult> => {
    if (!(await isWebMcpEnabled())) {
      return {
        content: "WebMCP page tools are disabled in settings.",
        isError: true
      }
    }
    const located = await locateTool(name)
    if (!located) {
      return {
        content: `WebMCP tool "${name}" is no longer available — the page that provided it may have navigated away or been closed.`,
        isError: true
      }
    }
    const result = await callWebMcpToolInTab(
      located.tabId,
      located.pageName,
      (args ?? {}) as Record<string, unknown>
    )
    return { content: result.content, isError: result.isError }
  }
})
