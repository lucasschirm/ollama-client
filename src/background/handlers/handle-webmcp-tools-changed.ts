import type { Runtime } from "webextension-polyfill"
import { setWebMcpTabTools } from "@/lib/webmcp/tab-registry"
import type { WebMcpToolDescriptor } from "@/lib/webmcp/types"

interface WebMcpToolsChangedMessage {
  type: string
  url?: unknown
  tools?: unknown
}

/**
 * A tab's content script announced the page's current WebMCP tool set.
 * Trust boundary: tabId/url come from the sender (browser-verified), never
 * from the page-controlled payload alone.
 */
export const handleWebMcpToolsChanged = (
  message: WebMcpToolsChangedMessage,
  sender: Runtime.MessageSender,
  sendResponse: (response: unknown) => void
): void => {
  const tabId = sender.tab?.id
  const url =
    sender.tab?.url ??
    (typeof message.url === "string" ? message.url : undefined)
  if (tabId === undefined || !url || !Array.isArray(message.tools)) {
    sendResponse({ success: false, error: "invalid webmcp payload" })
    return
  }
  setWebMcpTabTools(tabId, url, message.tools as WebMcpToolDescriptor[])
  sendResponse({ success: true })
}
