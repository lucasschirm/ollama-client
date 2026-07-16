import { afterEach, describe, expect, it, vi } from "vitest"
import {
  clearWebMcpTab,
  getAllWebMcpTabEntries,
  getWebMcpTabEntry,
  onWebMcpRegistryChange,
  resetWebMcpTabRegistryForTests,
  setWebMcpTabTools
} from "../tab-registry"

describe("webmcp tab registry", () => {
  afterEach(() => {
    resetWebMcpTabRegistryForTests()
  })

  it("stores sanitized tools with origin derived from the url", () => {
    const entry = setWebMcpTabTools(7, "https://shop.example/cart?x=1", [
      {
        name: "add to cart!",
        description: "adds",
        inputSchema: { type: "object", properties: {} }
      }
    ])
    expect(entry.origin).toBe("https://shop.example")
    expect(entry.tools).toHaveLength(1)
    expect(entry.tools[0]).toMatchObject({
      toolName: "webmcp_add_to_cart",
      pageName: "add to cart!",
      description: "adds"
    })
    expect(getWebMcpTabEntry(7)).toBe(entry)
  })

  it("uniquifies tool names that collide after sanitization", () => {
    const entry = setWebMcpTabTools(1, "https://a.example", [
      { name: "do it", description: "" },
      { name: "do-it", description: "" },
      { name: "do_it", description: "" }
    ])
    const names = entry.tools.map((t) => t.toolName)
    expect(new Set(names).size).toBe(3)
  })

  it("caps tools per tab at 32 and description length at 1000", () => {
    const tools = Array.from({ length: 50 }, (_, i) => ({
      name: `tool_${i}`,
      description: "d".repeat(5_000)
    }))
    const entry = setWebMcpTabTools(2, "https://b.example", tools)
    expect(entry.tools).toHaveLength(32)
    expect(entry.tools[0].description).toHaveLength(1_000)
  })

  it("drops tools without a usable name", () => {
    const entry = setWebMcpTabTools(3, "https://c.example", [
      { name: "", description: "" },
      { name: "ok", description: "" }
    ] as never)
    expect(entry.tools.map((t) => t.pageName)).toEqual(["ok"])
  })

  it("replaces a tab's entry on re-announce and clears it on demand", () => {
    setWebMcpTabTools(4, "https://d.example", [{ name: "a", description: "" }])
    setWebMcpTabTools(4, "https://d.example/next", [
      { name: "b", description: "" }
    ])
    expect(getWebMcpTabEntry(4)?.tools[0].pageName).toBe("b")
    clearWebMcpTab(4)
    expect(getWebMcpTabEntry(4)).toBeUndefined()
    expect(getAllWebMcpTabEntries()).toEqual([])
  })

  it("notifies change listeners on set and clear, and supports unsubscribe", () => {
    const listener = vi.fn()
    const unsubscribe = onWebMcpRegistryChange(listener)
    setWebMcpTabTools(5, "https://e.example", [])
    clearWebMcpTab(5)
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
    setWebMcpTabTools(6, "https://f.example", [])
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it("does not notify when clearing a tab that has no entry", () => {
    const listener = vi.fn()
    onWebMcpRegistryChange(listener)
    clearWebMcpTab(999)
    expect(listener).not.toHaveBeenCalled()
  })
})
