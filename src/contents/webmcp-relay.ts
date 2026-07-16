import { injectScript } from "wxt/utils/inject-script"
import { browser } from "@/lib/browser-api"
import { MESSAGE_KEYS } from "@/lib/constants"
import { isWebMcpEnabled } from "@/lib/webmcp/settings"
import {
  WEBMCP_BRIDGE_SOURCE,
  type WebMcpCallResultPayload,
  type WebMcpToolDescriptor
} from "@/lib/webmcp/types"
import { isExcludedUrl } from "./url-filter"

/**
 * ISOLATED-world relay between the MAIN-world WebMCP bridge and the
 * background service worker. Announcements flow up as one-shot runtime
 * messages; calls flow down via tabs.sendMessage and are matched to their
 * main-world responses by requestId.
 */

// Must stay strictly below the tool source's outer timeout
// (`CALL_TIMEOUT_MS` in `webmcp-tool-source.ts`, 20s) so this relay's more
// specific "page bridge didn't respond" error surfaces before the generic
// tool-loop timeout races it and silently drops a late page response.
const CALL_TIMEOUT_MS = 18_000
const LIST_TIMEOUT_MS = 3_000

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  timer: ReturnType<typeof setTimeout>
}

const pending = new Map<string, PendingRequest>()

const sendToMain = (
  message: Record<string, unknown>,
  timeoutMs: number
): Promise<unknown> => {
  const requestId = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId)
      reject(new Error("Timed out waiting for the page's WebMCP bridge"))
    }, timeoutMs)
    pending.set(requestId, { resolve, reject, timer })
    window.postMessage(
      {
        ...message,
        source: WEBMCP_BRIDGE_SOURCE,
        direction: "to-main",
        requestId
      },
      "*"
    )
  })
}

const settlePending = (requestId: string | undefined, value: unknown) => {
  if (!requestId) return
  const entry = pending.get(requestId)
  if (!entry) return
  pending.delete(requestId)
  clearTimeout(entry.timer)
  entry.resolve(value)
}

export const initWebMcpRelay = async (): Promise<void> => {
  if (!(await isWebMcpEnabled())) return
  if (await isExcludedUrl(window.location.href)) return

  // Listeners first, injection last: the bridge announces immediately on
  // adoption and we must not miss that first tools-changed.
  window.addEventListener("message", (event) => {
    if (event.source !== window) return
    const data = event.data as {
      source?: string
      direction?: string
      kind?: string
      requestId?: string
      tools?: WebMcpToolDescriptor[]
      result?: WebMcpCallResultPayload
    } | null
    if (
      !data ||
      data.source !== WEBMCP_BRIDGE_SOURCE ||
      data.direction !== "from-main"
    ) {
      return
    }
    if (data.kind === "tools-changed") {
      settlePending(data.requestId, data.tools ?? [])
      void browser.runtime
        .sendMessage({
          type: MESSAGE_KEYS.BROWSER.WEBMCP_TOOLS_CHANGED,
          url: window.location.href,
          tools: data.tools ?? []
        })
        .catch(() => {
          // Background asleep or shutting down — the next announce or an
          // explicit WEBMCP_LIST_TOOLS will resync.
        })
      return
    }
    if (data.kind === "call-result") {
      settlePending(data.requestId, data.result)
    }
  })

  browser.runtime.onMessage.addListener(((
    rawMessage: unknown,
    _sender: unknown,
    sendResponse: (response: unknown) => void
  ) => {
    const message = rawMessage as {
      type?: string
      name?: string
      args?: Record<string, unknown>
    }
    if (message?.type === MESSAGE_KEYS.BROWSER.WEBMCP_CALL_TOOL) {
      sendToMain(
        { kind: "call-tool", name: message.name, args: message.args ?? {} },
        CALL_TIMEOUT_MS
      )
        .then((result) => sendResponse({ success: true, result }))
        .catch((error: Error) =>
          sendResponse({ success: false, error: error.message })
        )
      return true
    }
    if (message?.type === MESSAGE_KEYS.BROWSER.WEBMCP_LIST_TOOLS) {
      sendToMain({ kind: "list-tools" }, LIST_TIMEOUT_MS)
        .then((tools) => sendResponse({ success: true, tools }))
        .catch((error: Error) =>
          sendResponse({ success: false, error: error.message })
        )
      return true
    }
    return undefined
  }) as Parameters<typeof browser.runtime.onMessage.addListener>[0])

  try {
    await injectScript("/webmcp-main.js")
  } catch (error) {
    console.warn("[WebMCP] failed to inject main-world bridge", error)
  }
}
