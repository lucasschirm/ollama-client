import type { Runtime } from "webextension-polyfill"
import { browser } from "@/lib/browser-api"
import { logger } from "@/lib/logger"
import { setWebMcpTabTools } from "@/lib/webmcp/tab-registry"
import type { WebMcpToolDescriptor } from "@/lib/webmcp/types"

interface WebMcpToolsChangedMessage {
  type: string
  url?: unknown
  tools?: unknown
}

/**
 * Safely calls sendResponse, handling cases where the message channel is
 * closed (e.g., when the tab navigates away or enters back/forward cache
 * right as a response is being sent). Mirrors safeSendResponse from
 * @/background/lib/utils, duplicated here because this handler's response
 * shape ({ success, error? }) deliberately differs from the router-wide
 * ChromeResponse contract that safeSendResponse expects.
 */
const safeSendWebMcpResponse = (
  sendResponse: (response: unknown) => void,
  response: unknown
): void => {
  try {
    sendResponse(response)
  } catch (error) {
    // Message channel closed (e.g., tab in back/forward cache)
    // This is expected and not an error condition
    if (browser.runtime.lastError) {
      logger.debug(
        "Could not send response, channel may be closed",
        "BackgroundUtils",
        { error: browser.runtime.lastError.message }
      )
    } else {
      logger.debug("Could not send response", "BackgroundUtils", { error })
    }
  }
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
    safeSendWebMcpResponse(sendResponse, {
      success: false,
      error: "invalid webmcp payload"
    })
    return
  }
  setWebMcpTabTools(tabId, url, message.tools as WebMcpToolDescriptor[])
  safeSendWebMcpResponse(sendResponse, { success: true })
}
