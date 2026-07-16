import { describe, expect, it } from "vitest"
import {
  flattenCallToolResult,
  normalizeWebMcpInputSchema,
  sanitizeWebMcpToolName,
  WEBMCP_TOOL_PREFIX
} from "../tool-naming"

describe("sanitizeWebMcpToolName", () => {
  it("prefixes and preserves already-valid names", () => {
    expect(sanitizeWebMcpToolName("add-to-cart", new Set())).toBe(
      `${WEBMCP_TOOL_PREFIX}add-to-cart`
    )
  })

  it("replaces invalid characters and collapses runs of underscores", () => {
    expect(sanitizeWebMcpToolName("my tool!!v2", new Set())).toBe(
      `${WEBMCP_TOOL_PREFIX}my_tool_v2`
    )
  })

  it("falls back to 'tool' for names that sanitize to nothing", () => {
    expect(sanitizeWebMcpToolName("???", new Set())).toBe(
      `${WEBMCP_TOOL_PREFIX}tool`
    )
  })

  it("caps the result at 64 characters", () => {
    const name = sanitizeWebMcpToolName("x".repeat(200), new Set())
    expect(name.length).toBeLessThanOrEqual(64)
    expect(name.startsWith(WEBMCP_TOOL_PREFIX)).toBe(true)
  })

  it("uniquifies collisions with a numeric suffix", () => {
    const taken = new Set([`${WEBMCP_TOOL_PREFIX}search`])
    expect(sanitizeWebMcpToolName("search", taken)).toBe(
      `${WEBMCP_TOOL_PREFIX}search_2`
    )
    taken.add(`${WEBMCP_TOOL_PREFIX}search_2`)
    expect(sanitizeWebMcpToolName("search", taken)).toBe(
      `${WEBMCP_TOOL_PREFIX}search_3`
    )
  })
})

describe("normalizeWebMcpInputSchema", () => {
  it("passes through a valid object schema", () => {
    const schema = {
      type: "object",
      properties: { q: { type: "string" } },
      required: ["q"]
    }
    expect(normalizeWebMcpInputSchema(schema)).toEqual(schema)
  })

  it("drops non-string entries from required", () => {
    const schema = { type: "object", properties: {}, required: ["a", 1, null] }
    expect(normalizeWebMcpInputSchema(schema)).toEqual({
      type: "object",
      properties: {},
      required: ["a"]
    })
  })

  it("returns an empty object schema for garbage input", () => {
    for (const bad of [undefined, null, 42, "x", { type: "string" }]) {
      expect(normalizeWebMcpInputSchema(bad)).toEqual({
        type: "object",
        properties: {}
      })
    }
  })
})

describe("flattenCallToolResult", () => {
  it("joins text content parts", () => {
    expect(
      flattenCallToolResult({
        content: [
          { type: "text", text: "line one" },
          { type: "text", text: "line two" }
        ]
      })
    ).toEqual({ content: "line one\nline two", isError: false })
  })

  it("marks non-text parts and appends structuredContent as JSON", () => {
    const result = flattenCallToolResult({
      content: [{ type: "image", data: "..." }],
      structuredContent: { id: 7 }
    })
    expect(result.content).toBe('[image content]\n{"id":7}')
    expect(result.isError).toBe(false)
  })

  it("propagates isError", () => {
    expect(
      flattenCallToolResult({
        content: [{ type: "text", text: "boom" }],
        isError: true
      })
    ).toEqual({ content: "boom", isError: true })
  })

  it("stringifies plain values and unknown shapes", () => {
    expect(flattenCallToolResult("hello")).toEqual({
      content: "hello",
      isError: false
    })
    expect(flattenCallToolResult({ foo: "bar" })).toEqual({
      content: '{"foo":"bar"}',
      isError: false
    })
    expect(flattenCallToolResult(undefined)).toEqual({
      content: "",
      isError: false
    })
  })
})
