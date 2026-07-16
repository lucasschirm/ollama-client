import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  resetWebMcpTabRegistryForTests,
  setWebMcpTabTools
} from "@/lib/webmcp/tab-registry"

const isWebMcpEnabledMock = vi.fn()
vi.mock("@/lib/webmcp/settings", () => ({
  isWebMcpEnabled: () => isWebMcpEnabledMock()
}))

const callToolMock = vi.fn()
const listToolsMock = vi.fn()
vi.mock("@/lib/webmcp/call-page-tool", () => ({
  callWebMcpToolInTab: (...args: unknown[]) => callToolMock(...args),
  listWebMcpToolsInTab: (...args: unknown[]) => listToolsMock(...args)
}))

const tabsQueryMock = vi.fn()
vi.mock("@/lib/browser-api", () => ({
  browser: { tabs: { query: (...args: unknown[]) => tabsQueryMock(...args) } }
}))

import { createWebMcpToolSource } from "../webmcp-tool-source"

describe("createWebMcpToolSource", () => {
  const source = createWebMcpToolSource()

  beforeEach(() => {
    isWebMcpEnabledMock.mockResolvedValue(true)
    tabsQueryMock.mockResolvedValue([{ id: 10, url: "https://app.example/x" }])
    callToolMock.mockReset()
    listToolsMock.mockReset().mockResolvedValue(null)
  })

  afterEach(() => {
    resetWebMcpTabRegistryForTests()
  })

  it("has the stable source id", () => {
    expect(source.id).toBe("webmcp")
  })

  it("lists nothing when the feature is disabled", async () => {
    isWebMcpEnabledMock.mockResolvedValue(false)
    setWebMcpTabTools(10, "https://app.example/x", [
      { name: "t", description: "" }
    ])
    await expect(source.listTools()).resolves.toEqual([])
  })

  it("lists nothing when the active tab has no announced tools", async () => {
    setWebMcpTabTools(99, "https://other.example", [
      { name: "t", description: "" }
    ])
    await expect(source.listTools()).resolves.toEqual([])
  })

  it("maps the active tab's tools to guarded ToolDefinitions", async () => {
    setWebMcpTabTools(10, "https://app.example/x", [
      {
        name: "add-note",
        description: "Adds a note",
        inputSchema: {
          type: "object",
          properties: { text: { type: "string" } },
          required: ["text"]
        }
      }
    ])
    const [definition] = await source.listTools()
    expect(definition).toMatchObject({
      name: "webmcp_add-note",
      category: "external",
      risk: "high",
      cacheable: false,
      displayNameKey: "chat.reasoning.trace.webmcp",
      requires: ["tabs"],
      runtime: { timeoutMs: 20_000 },
      origin: "https://app.example"
    })
    expect(definition.description).toContain("https://app.example")
    expect(definition.description).toContain("Adds a note")
    expect(definition.parameters).toEqual({
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"]
    })
  })

  it("calls the owning tab with the original page tool name", async () => {
    setWebMcpTabTools(10, "https://app.example/x", [
      { name: "add note", description: "" }
    ])
    callToolMock.mockResolvedValue({ content: "done", isError: false })
    const result = await source.callTool("webmcp_add_note", { text: "hi" }, {})
    expect(callToolMock).toHaveBeenCalledWith(10, "add note", { text: "hi" })
    expect(result).toEqual({ content: "done", isError: false })
  })

  it("falls back to any tab holding the tool when the active tab lacks it", async () => {
    setWebMcpTabTools(20, "https://bg.example", [
      { name: "bg-tool", description: "" }
    ])
    callToolMock.mockResolvedValue({ content: "ok", isError: false })
    const result = await source.callTool("webmcp_bg-tool", {}, {})
    expect(callToolMock).toHaveBeenCalledWith(20, "bg-tool", {})
    expect(result.isError).toBeFalsy()
  })

  it("rehydrates from the active tab after an MV3 worker restart", async () => {
    // registry empty (fresh worker), but the page still has the tool
    listToolsMock.mockResolvedValue([{ name: "revived", description: "" }])
    callToolMock.mockResolvedValue({ content: "back", isError: false })
    const result = await source.callTool("webmcp_revived", {}, {})
    expect(listToolsMock).toHaveBeenCalledWith(10)
    expect(callToolMock).toHaveBeenCalledWith(10, "revived", {})
    expect(result).toEqual({ content: "back", isError: false })
  })

  it("returns an isError result for tools that no longer exist anywhere", async () => {
    const result = await source.callTool("webmcp_gone", {}, {})
    expect(result.isError).toBe(true)
    expect(result.content).toContain("webmcp_gone")
  })

  it("refuses calls when the feature is disabled", async () => {
    isWebMcpEnabledMock.mockResolvedValue(false)
    const result = await source.callTool("webmcp_x", {}, {})
    expect(result.isError).toBe(true)
    expect(callToolMock).not.toHaveBeenCalled()
  })
})
