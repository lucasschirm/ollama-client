import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Listener = (...args: any[]) => void
const listeners: Record<"onRemoved" | "onUpdated" | "onActivated", Listener[]> =
  {
    onRemoved: [],
    onUpdated: [],
    onActivated: []
  }
const sendMessageMock = vi.fn()

vi.mock("@/lib/browser-api", () => ({
  browser: {
    tabs: {
      onRemoved: {
        addListener: (fn: Listener) => listeners.onRemoved.push(fn)
      },
      onUpdated: {
        addListener: (fn: Listener) => listeners.onUpdated.push(fn)
      },
      onActivated: {
        addListener: (fn: Listener) => listeners.onActivated.push(fn)
      },
      sendMessage: (...args: unknown[]) => sendMessageMock(...args)
    }
  }
}))

import { registerWebMcpTabLifecycle } from "../tab-lifecycle"
import {
  getWebMcpTabEntry,
  resetWebMcpTabRegistryForTests,
  setWebMcpTabTools
} from "../tab-registry"

describe("registerWebMcpTabLifecycle", () => {
  const onChange = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()
    listeners.onRemoved.length = 0
    listeners.onUpdated.length = 0
    listeners.onActivated.length = 0
    sendMessageMock.mockReset().mockResolvedValue({ success: false })
    onChange.mockReset()
    registerWebMcpTabLifecycle(onChange)
  })

  afterEach(() => {
    vi.useRealTimers()
    resetWebMcpTabRegistryForTests()
  })

  it("clears a tab's tools when the tab is removed", () => {
    setWebMcpTabTools(1, "https://a.example", [{ name: "t", description: "" }])
    listeners.onRemoved[0](1)
    expect(getWebMcpTabEntry(1)).toBeUndefined()
  })

  it("clears a tab's tools when the tab starts loading a new page", () => {
    setWebMcpTabTools(2, "https://a.example", [{ name: "t", description: "" }])
    listeners.onUpdated[0](2, { status: "loading" })
    expect(getWebMcpTabEntry(2)).toBeUndefined()
  })

  it("clears on a bare URL change (SPA navigation) and re-lists after a delay", async () => {
    setWebMcpTabTools(3, "https://a.example/page1", [
      { name: "t", description: "" }
    ])
    sendMessageMock.mockResolvedValue({
      success: true,
      tools: [{ name: "fresh", description: "" }]
    })
    listeners.onUpdated[0](3, { url: "https://a.example/page2" })
    expect(getWebMcpTabEntry(3)).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(getWebMcpTabEntry(3)?.tools[0].pageName).toBe("fresh")
    expect(getWebMcpTabEntry(3)?.url).toBe("https://a.example/page2")
  })

  it("does not re-list when the tab had no tools registered", async () => {
    listeners.onUpdated[0](4, { url: "https://b.example/page2" })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sendMessageMock).not.toHaveBeenCalled()
  })

  it("ignores onUpdated events without url or loading status", () => {
    setWebMcpTabTools(5, "https://c.example", [{ name: "t", description: "" }])
    listeners.onUpdated[0](5, { title: "new title" })
    expect(getWebMcpTabEntry(5)).toBeDefined()
  })

  it("does not invalidate the cache on tab switch when no tab has WebMCP tools", () => {
    listeners.onActivated[0]({ tabId: 9, windowId: 1 })
    expect(onChange).not.toHaveBeenCalled()
  })

  it("fires onChange on tab switch once at least one tab has WebMCP tools", () => {
    setWebMcpTabTools(7, "https://e.example", [{ name: "t", description: "" }])
    onChange.mockClear()

    listeners.onActivated[0]({ tabId: 9, windowId: 1 })
    expect(onChange).toHaveBeenCalled()
  })

  it("fires onChange when registry contents change", () => {
    setWebMcpTabTools(6, "https://d.example", [])
    expect(onChange).toHaveBeenCalled()
  })
})
