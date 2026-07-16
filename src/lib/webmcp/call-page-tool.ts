import { browser } from "@/lib/browser-api"
import { MESSAGE_KEYS } from "@/lib/constants"
import type { WebMcpCallResultPayload, WebMcpToolDescriptor } from "./types"

interface WebMcpCallResponse {
  success: boolean
  result?: WebMcpCallResultPayload
  error?: string
}

interface WebMcpListResponse {
  success: boolean
  tools?: WebMcpToolDescriptor[]
  error?: string
}

/** Ask a tab's relay to execute a page tool. Never throws. */
export const callWebMcpToolInTab = async (
  tabId: number,
  pageToolName: string,
  args: Record<string, unknown>
): Promise<WebMcpCallResultPayload> => {
  let response: WebMcpCallResponse | undefined
  try {
    response = (await browser.tabs.sendMessage(tabId, {
      type: MESSAGE_KEYS.BROWSER.WEBMCP_CALL_TOOL,
      name: pageToolName,
      args
    })) as WebMcpCallResponse
  } catch (error) {
    return {
      content: `Could not reach the page that provides this tool: ${
        error instanceof Error ? error.message : String(error)
      }`,
      isError: true
    }
  }
  if (!response?.success || !response.result) {
    return {
      content: `WebMCP tool call failed: ${response?.error ?? "no response from the page"}`,
      isError: true
    }
  }
  return response.result
}

/** Ask a tab's relay for its current tool list. Null when unreachable. */
export const listWebMcpToolsInTab = async (
  tabId: number
): Promise<WebMcpToolDescriptor[] | null> => {
  try {
    const response = (await browser.tabs.sendMessage(tabId, {
      type: MESSAGE_KEYS.BROWSER.WEBMCP_LIST_TOOLS
    })) as WebMcpListResponse
    return response?.success && Array.isArray(response.tools)
      ? response.tools
      : null
  } catch {
    return null
  }
}
