import { afterEach, describe, expect, it } from "vitest"
import {
  initWebMcpMainWorldBridge,
  type WebMcpBridgeHandle
} from "../main-world-bridge"
import { WEBMCP_BRIDGE_SOURCE } from "../types"

type AnyRecord = Record<string, any>

const waitForMessage = (
  predicate: (data: AnyRecord) => boolean,
  timeoutMs = 2000
): Promise<AnyRecord> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener("message", listener)
      reject(new Error("timed out waiting for bridge message"))
    }, timeoutMs)
    const listener = (event: MessageEvent) => {
      const data = event.data as AnyRecord
      if (data && predicate(data)) {
        clearTimeout(timer)
        window.removeEventListener("message", listener)
        resolve(data)
      }
    }
    window.addEventListener("message", listener)
  })

const sendToMain = (data: AnyRecord) => {
  window.dispatchEvent(
    new MessageEvent("message", {
      data: {
        ...data,
        source: WEBMCP_BRIDGE_SOURCE,
        direction: "to-main"
      },
      source: window
    })
  )
}

const fromMain =
  (kind: string, extra?: (d: AnyRecord) => boolean) => (d: AnyRecord) =>
    d.source === WEBMCP_BRIDGE_SOURCE &&
    d.direction === "from-main" &&
    d.kind === kind &&
    (extra ? extra(d) : true)

describe("initWebMcpMainWorldBridge", () => {
  let handle: WebMcpBridgeHandle | undefined

  afterEach(() => {
    handle?.dispose()
    handle = undefined
    delete (navigator as AnyRecord).modelContext
    delete (navigator as AnyRecord).modelContextTesting
    delete (document as AnyRecord).modelContext
  })

  it("installs a recorder modelContext on document (current proposal) and navigator (legacy) when none exists", () => {
    handle = initWebMcpMainWorldBridge()
    const docMc = (document as AnyRecord).modelContext
    const navMc = (navigator as AnyRecord).modelContext
    expect(typeof docMc?.registerTool).toBe("function")
    expect(typeof docMc?.provideContext).toBe("function")
    expect(navMc).toBe(docMc)
  })

  it("captures a tool registered via document.modelContext (current WebMCP proposal)", async () => {
    handle = initWebMcpMainWorldBridge()
    const announced = waitForMessage(
      fromMain("tools-changed", (d) => d.tools.length === 1)
    )
    // Mirrors real-world pages (e.g. Chrome's WebMCP origin-trial demos)
    // that gate registration on `document.modelContext` rather than
    // `navigator.modelContext`.
    ;(document as AnyRecord).modelContext.registerTool({
      name: "make_pizza",
      description: "Makes a pizza",
      execute: async () => ({ content: [{ type: "text", text: "ok" }] })
    })
    const message = await announced
    expect(message.tools[0]).toMatchObject({ name: "make_pizza" })
  })

  it("adopts a pre-existing document.modelContext implementation", async () => {
    const pageRegistry = new Map<string, AnyRecord>()
    ;(document as AnyRecord).modelContext = {
      registerTool: (tool: AnyRecord) => pageRegistry.set(tool.name, tool),
      provideContext: () => {},
      listTools: () =>
        [...pageRegistry.values()].map(({ execute, ...meta }) => meta)
    }
    ;(document as AnyRecord).modelContext.registerTool({
      name: "pizza-preexisting",
      description: "was here first",
      execute: async () => ({ content: [{ type: "text", text: "old" }] })
    })
    handle = initWebMcpMainWorldBridge()
    const announced = await waitForMessage(
      fromMain("tools-changed", (d) =>
        d.tools.some((t: AnyRecord) => t.name === "pizza-preexisting")
      )
    )
    expect(announced.tools).toHaveLength(1)
  })

  it("prefers an existing document.modelContext over navigator.modelContext when both are present", async () => {
    const docRegistry = new Map<string, AnyRecord>()
    ;(document as AnyRecord).modelContext = {
      registerTool: (tool: AnyRecord) => docRegistry.set(tool.name, tool),
      provideContext: () => {},
      listTools: () =>
        [...docRegistry.values()].map(({ execute, ...meta }) => meta)
    }
    const navRegistry = new Map<string, AnyRecord>()
    ;(navigator as AnyRecord).modelContext = {
      registerTool: (tool: AnyRecord) => navRegistry.set(tool.name, tool),
      provideContext: () => {},
      listTools: () =>
        [...navRegistry.values()].map(({ execute, ...meta }) => meta)
    }
    ;(document as AnyRecord).modelContext.registerTool({
      name: "doc-tool",
      description: "",
      execute: async () => ({ content: [] })
    })
    ;(navigator as AnyRecord).modelContext.registerTool({
      name: "nav-tool",
      description: "",
      execute: async () => ({ content: [] })
    })
    handle = initWebMcpMainWorldBridge()
    const announced = await waitForMessage(
      fromMain("tools-changed", (d) => d.tools.length > 0)
    )
    expect(announced.tools.map((t: AnyRecord) => t.name)).toEqual(["doc-tool"])
  })

  it("announces tools registered through the recorder", async () => {
    handle = initWebMcpMainWorldBridge()
    const announced = waitForMessage(
      fromMain("tools-changed", (d) => d.tools.length === 1)
    )
    ;(navigator as AnyRecord).modelContext.registerTool({
      name: "add-note",
      description: "Add a note",
      inputSchema: { type: "object", properties: { text: { type: "string" } } },
      execute: async () => ({ content: [{ type: "text", text: "ok" }] })
    })
    const message = await announced
    expect(message.tools[0]).toMatchObject({
      name: "add-note",
      description: "Add a note"
    })
  })

  it("adopts and wraps a pre-existing modelContext", async () => {
    const pageRegistry = new Map<string, AnyRecord>()
    ;(navigator as AnyRecord).modelContext = {
      registerTool: (tool: AnyRecord) => pageRegistry.set(tool.name, tool),
      provideContext: () => {},
      listTools: () =>
        [...pageRegistry.values()].map(({ execute, ...meta }) => meta)
    }
    ;(navigator as AnyRecord).modelContext.registerTool({
      name: "pre-existing",
      description: "was here first",
      execute: async () => ({ content: [{ type: "text", text: "old" }] })
    })
    handle = initWebMcpMainWorldBridge()
    const announced = await waitForMessage(
      fromMain("tools-changed", (d) =>
        d.tools.some((t: AnyRecord) => t.name === "pre-existing")
      )
    )
    expect(announced.tools).toHaveLength(1)
    // and registrations after adoption are captured too
    const second = waitForMessage(
      fromMain("tools-changed", (d) => d.tools.length === 2)
    )
    ;(navigator as AnyRecord).modelContext.registerTool({
      name: "late",
      description: "registered after adoption",
      execute: async () => ({ content: [{ type: "text", text: "new" }] })
    })
    await second
    expect(pageRegistry.has("late")).toBe(true) // original still called
  })

  it("executes a captured tool on call-tool and posts call-result", async () => {
    handle = initWebMcpMainWorldBridge()
    ;(navigator as AnyRecord).modelContext.registerTool({
      name: "echo",
      description: "echo",
      execute: async (args: AnyRecord) => ({
        content: [{ type: "text", text: `echo:${args.value}` }]
      })
    })
    const result = waitForMessage(
      fromMain("call-result", (d) => d.requestId === "r1")
    )
    sendToMain({
      kind: "call-tool",
      requestId: "r1",
      name: "echo",
      args: { value: "hi" }
    })
    expect((await result).result).toEqual({
      content: "echo:hi",
      isError: false
    })
  })

  it("returns an isError result when a tool throws", async () => {
    handle = initWebMcpMainWorldBridge()
    ;(navigator as AnyRecord).modelContext.registerTool({
      name: "broken",
      description: "always throws",
      execute: async () => {
        throw new Error("page exploded")
      }
    })
    const result = waitForMessage(
      fromMain("call-result", (d) => d.requestId === "r2")
    )
    sendToMain({ kind: "call-tool", requestId: "r2", name: "broken", args: {} })
    const message = await result
    expect(message.result.isError).toBe(true)
    expect(message.result.content).toContain("page exploded")
  })

  it("returns an isError result for unknown tools", async () => {
    handle = initWebMcpMainWorldBridge()
    const result = waitForMessage(
      fromMain("call-result", (d) => d.requestId === "r3")
    )
    sendToMain({ kind: "call-tool", requestId: "r3", name: "ghost", args: {} })
    expect((await result).result.isError).toBe(true)
  })

  it("unregisters a tool when its AbortSignal fires", async () => {
    handle = initWebMcpMainWorldBridge()
    const controller = new AbortController()
    const oneTool = waitForMessage(
      fromMain("tools-changed", (d) => d.tools.length === 1)
    )
    ;(navigator as AnyRecord).modelContext.registerTool(
      {
        name: "ephemeral",
        description: "aborts",
        execute: async () => ({ content: [] })
      },
      { signal: controller.signal }
    )
    await oneTool
    const empty = waitForMessage(
      fromMain("tools-changed", (d) => d.tools.length === 0)
    )
    controller.abort()
    await empty
  })

  it("replaces the provideContext bucket wholesale", async () => {
    handle = initWebMcpMainWorldBridge()
    const mc = (navigator as AnyRecord).modelContext
    const two = waitForMessage(
      fromMain("tools-changed", (d) => d.tools.length === 2)
    )
    mc.provideContext({
      tools: [
        { name: "a", description: "", execute: async () => ({ content: [] }) },
        { name: "b", description: "", execute: async () => ({ content: [] }) }
      ]
    })
    await two
    const one = waitForMessage(
      fromMain(
        "tools-changed",
        (d) => d.tools.length === 1 && d.tools[0].name === "c"
      )
    )
    mc.provideContext({
      tools: [
        { name: "c", description: "", execute: async () => ({ content: [] }) }
      ]
    })
    await one
  })

  it("answers list-tools with a requestId-tagged tools-changed", async () => {
    handle = initWebMcpMainWorldBridge()
    const reply = waitForMessage(
      fromMain("tools-changed", (d) => d.requestId === "list-1")
    )
    sendToMain({ kind: "list-tools", requestId: "list-1" })
    expect((await reply).tools).toEqual([])
  })

  it("ignores a to-main message when event.source does not match the bridge window", async () => {
    handle = initWebMcpMainWorldBridge()
    const registered = waitForMessage(
      fromMain("tools-changed", (d) => d.tools.length === 1)
    )
    ;(navigator as AnyRecord).modelContext.registerTool({
      name: "echo",
      description: "echo",
      execute: async (args: AnyRecord) => ({
        content: [{ type: "text", text: `echo:${args.value}` }]
      })
    })
    await registered

    // Deliberately does NOT use sendToMain: it always sets `source: window`.
    // Here `source` is omitted from the MessageEventInit, so the native
    // event.source is null — a stand-in for a spoofed sender (e.g. an
    // iframe or another window) that isn't the bridge's own window. The
    // envelope's `data.source` string tag is still correct, isolating the
    // assertion to the `event.source !== win` boundary check itself.
    const spoofedReply = waitForMessage(
      fromMain("call-result", (d) => d.requestId === "spoofed"),
      150
    )
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          source: WEBMCP_BRIDGE_SOURCE,
          direction: "to-main",
          kind: "call-tool",
          requestId: "spoofed",
          name: "echo",
          args: { value: "hi" }
        }
      })
    )
    await expect(spoofedReply).rejects.toThrow(
      "timed out waiting for bridge message"
    )
  })
})
