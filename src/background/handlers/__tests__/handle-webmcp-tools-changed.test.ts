import { afterEach, describe, expect, it, vi } from "vitest"
import {
  getWebMcpTabEntry,
  resetWebMcpTabRegistryForTests
} from "@/lib/webmcp/tab-registry"
import { handleWebMcpToolsChanged } from "../handle-webmcp-tools-changed"

describe("handleWebMcpToolsChanged", () => {
  afterEach(() => {
    resetWebMcpTabRegistryForTests()
  })

  it("stores announced tools keyed by the sender tab", () => {
    const sendResponse = vi.fn()
    handleWebMcpToolsChanged(
      {
        type: "webmcp-tools-changed",
        url: "https://page.example/app",
        tools: [{ name: "do-thing", description: "does a thing" }]
      },
      { tab: { id: 42, url: "https://page.example/app" } } as never,
      sendResponse
    )
    expect(sendResponse).toHaveBeenCalledWith({ success: true })
    expect(getWebMcpTabEntry(42)?.tools[0].pageName).toBe("do-thing")
  })

  it("prefers the sender tab's url over the payload url", () => {
    handleWebMcpToolsChanged(
      { type: "webmcp-tools-changed", url: "https://spoof.example", tools: [] },
      { tab: { id: 43, url: "https://real.example/x" } } as never,
      vi.fn()
    )
    expect(getWebMcpTabEntry(43)?.origin).toBe("https://real.example")
  })

  it("rejects messages without a sender tab (not from a content script)", () => {
    const sendResponse = vi.fn()
    handleWebMcpToolsChanged(
      { type: "webmcp-tools-changed", url: "https://x.example", tools: [] },
      {} as never,
      sendResponse
    )
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "invalid webmcp payload"
    })
  })

  it("rejects malformed tool payloads", () => {
    const sendResponse = vi.fn()
    handleWebMcpToolsChanged(
      { type: "webmcp-tools-changed", url: "https://x.example", tools: "nope" },
      { tab: { id: 44, url: "https://x.example" } } as never,
      sendResponse
    )
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: "invalid webmcp payload"
    })
    expect(getWebMcpTabEntry(44)).toBeUndefined()
  })

  it("does not propagate when sendResponse throws (channel closed)", () => {
    const sendResponse = vi.fn(() => {
      throw new Error("Attempting to use a disconnected port object")
    })
    expect(() =>
      handleWebMcpToolsChanged(
        {
          type: "webmcp-tools-changed",
          url: "https://page.example/app",
          tools: [{ name: "do-thing", description: "does a thing" }]
        },
        { tab: { id: 45, url: "https://page.example/app" } } as never,
        sendResponse
      )
    ).not.toThrow()
    expect(sendResponse).toHaveBeenCalledWith({ success: true })
    // The tab-tool registration itself still happened before the
    // channel-closed response failure.
    expect(getWebMcpTabEntry(45)?.tools[0].pageName).toBe("do-thing")
  })
})
