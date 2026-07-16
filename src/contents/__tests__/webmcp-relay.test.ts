import { beforeEach, describe, expect, it, vi } from "vitest"
import { MESSAGE_KEYS } from "@/lib/constants"
import { WEBMCP_BRIDGE_SOURCE } from "@/lib/webmcp/types"

const injectScriptMock = vi.fn().mockResolvedValue(undefined)
vi.mock("wxt/utils/inject-script", () => ({
  injectScript: (...args: unknown[]) => injectScriptMock(...args)
}))

const isWebMcpEnabledMock = vi.fn()
vi.mock("@/lib/webmcp/settings", () => ({
  isWebMcpEnabled: () => isWebMcpEnabledMock()
}))

const isExcludedUrlMock = vi.fn()
vi.mock("../url-filter", () => ({
  isExcludedUrl: (url: string) => isExcludedUrlMock(url)
}))

const sendMessageMock = vi.fn().mockResolvedValue(undefined)
let runtimeListener:
  | ((message: any, sender: any, sendResponse: (r: unknown) => void) => unknown)
  | undefined
vi.mock("@/lib/browser-api", () => ({
  browser: {
    runtime: {
      sendMessage: (...args: unknown[]) => sendMessageMock(...args),
      onMessage: {
        addListener: (fn: any) => {
          runtimeListener = fn
        }
      }
    }
  }
}))

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

const dispatchFromMain = (data: Record<string, unknown>) => {
  window.dispatchEvent(
    new MessageEvent("message", {
      data: { ...data, source: WEBMCP_BRIDGE_SOURCE, direction: "from-main" },
      source: window
    })
  )
}

describe("initWebMcpRelay", () => {
  beforeEach(() => {
    vi.resetModules()
    runtimeListener = undefined
    injectScriptMock.mockClear().mockResolvedValue(undefined)
    sendMessageMock.mockClear().mockResolvedValue(undefined)
    isWebMcpEnabledMock.mockResolvedValue(true)
    isExcludedUrlMock.mockResolvedValue(false)
  })

  const init = async () => {
    const { initWebMcpRelay } = await import("../webmcp-relay")
    await initWebMcpRelay()
  }

  it("does nothing when the feature is disabled", async () => {
    isWebMcpEnabledMock.mockResolvedValue(false)
    await init()
    expect(injectScriptMock).not.toHaveBeenCalled()
    expect(runtimeListener).toBeUndefined()
  })

  it("does nothing on excluded URLs", async () => {
    isExcludedUrlMock.mockResolvedValue(true)
    await init()
    expect(injectScriptMock).not.toHaveBeenCalled()
  })

  it("injects the main-world script when enabled", async () => {
    await init()
    expect(injectScriptMock).toHaveBeenCalledWith("/webmcp-main.js")
  })

  it("forwards tools-changed announcements to the background", async () => {
    await init()
    dispatchFromMain({
      kind: "tools-changed",
      tools: [{ name: "a", description: "" }]
    })
    await flush()
    expect(sendMessageMock).toHaveBeenCalledWith({
      type: MESSAGE_KEYS.BROWSER.WEBMCP_TOOLS_CHANGED,
      url: window.location.href,
      tools: [{ name: "a", description: "" }]
    })
  })

  it("round-trips a call-tool request to the main world", async () => {
    await init()
    // Capture the to-main postMessage so we can echo its requestId back.
    const posted: Record<string, any>[] = []
    const capture = (event: MessageEvent) => {
      if (event.data?.direction === "to-main") posted.push(event.data)
    }
    window.addEventListener("message", capture)

    const sendResponse = vi.fn()
    const returned = runtimeListener?.(
      {
        type: MESSAGE_KEYS.BROWSER.WEBMCP_CALL_TOOL,
        name: "echo",
        args: { value: "hi" }
      },
      {},
      sendResponse
    )
    expect(returned).toBe(true) // async sendResponse contract

    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({ kind: "call-tool", name: "echo" })

    dispatchFromMain({
      kind: "call-result",
      requestId: posted[0].requestId,
      result: { content: "echo:hi", isError: false }
    })
    await vi.waitFor(() =>
      expect(sendResponse).toHaveBeenCalledWith({
        success: true,
        result: { content: "echo:hi", isError: false }
      })
    )
    window.removeEventListener("message", capture)
  })

  it("answers list-tools with the tools echoed from the main world", async () => {
    await init()
    const posted: Record<string, any>[] = []
    const capture = (event: MessageEvent) => {
      if (event.data?.direction === "to-main") posted.push(event.data)
    }
    window.addEventListener("message", capture)

    const sendResponse = vi.fn()
    runtimeListener?.(
      { type: MESSAGE_KEYS.BROWSER.WEBMCP_LIST_TOOLS },
      {},
      sendResponse
    )
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    dispatchFromMain({
      kind: "tools-changed",
      requestId: posted[0].requestId,
      tools: [{ name: "x", description: "" }]
    })
    await vi.waitFor(() =>
      expect(sendResponse).toHaveBeenCalledWith({
        success: true,
        tools: [{ name: "x", description: "" }]
      })
    )
    window.removeEventListener("message", capture)
  })
})
