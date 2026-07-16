import { flattenCallToolResult } from "./tool-naming"
import {
  WEBMCP_BRIDGE_SOURCE,
  type WebMcpCallResultPayload,
  type WebMcpToolDescriptor
} from "./types"

/**
 * MAIN-world bridge. Runs inside the page, so it must never touch
 * browser.*, chrome.*, or extension storage — window/navigator only.
 * All extension-side coordination happens through window.postMessage,
 * relayed by src/contents/webmcp-relay.ts.
 */

interface PageTool {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
  execute?: (args: Record<string, unknown>) => unknown
}

interface ModelContextLike {
  registerTool?: (tool: PageTool, options?: { signal?: AbortSignal }) => unknown
  provideContext?: (options?: { tools?: PageTool[] }) => unknown
  listTools?: () => unknown
}

export interface WebMcpBridgeHandle {
  dispose: () => void
}

const POLL_INTERVAL_MS = 1_000
const ANNOUNCE_DEBOUNCE_MS = 50

export const initWebMcpMainWorldBridge = (
  win: Window & typeof globalThis = window
): WebMcpBridgeHandle => {
  // Bucket B: registerTool() registrations, keyed by page tool name.
  const registeredTools = new Map<string, PageTool>()
  // Bucket A: the last provideContext({ tools }) call replaces this wholesale.
  let providedTools: PageTool[] = []
  let recorder: ModelContextLike | null = null
  let adopted: ModelContextLike | null = null
  let announceTimer: ReturnType<typeof setTimeout> | null = null
  // Once a surface (document or navigator) is chosen — either because it
  // already held a foreign implementation, or because it's where we install
  // our own recorder — later polls only watch that one surface for a
  // replacement. Without this, a page that (unusually) sets both surfaces to
  // different objects would cause detect() to flip-flop between them on
  // every poll tick.
  let watchedSurface: (() => ModelContextLike | undefined) | null = null

  // document.modelContext is the current WebMCP proposal (e.g. Chrome's
  // origin-trial reference implementation); navigator.modelContext is the
  // earlier convention (e.g. @mcp-b/webmcp-polyfill) kept for legacy pages.
  // window.modelContext is not part of either convention.
  const doc = win.document as Document & { modelContext?: ModelContextLike }
  const nav = win.navigator as Navigator & {
    modelContext?: ModelContextLike
    modelContextTesting?: {
      listTools?: () => unknown
      executeTool?: (name: string, argsJson: string) => unknown
    }
  }

  const post = (message: Record<string, unknown>) => {
    win.postMessage(
      { ...message, source: WEBMCP_BRIDGE_SOURCE, direction: "from-main" },
      "*"
    )
  }

  const toDescriptor = (tool: PageTool): WebMcpToolDescriptor | null => {
    if (!tool || typeof tool.name !== "string" || tool.name.length === 0) {
      return null
    }
    let inputSchema: Record<string, unknown> | undefined
    try {
      // Round-trip guarantees the schema is structured-clone-safe.
      inputSchema = tool.inputSchema
        ? (JSON.parse(JSON.stringify(tool.inputSchema)) as Record<
            string,
            unknown
          >)
        : undefined
    } catch {
      inputSchema = undefined
    }
    return {
      name: tool.name,
      description: typeof tool.description === "string" ? tool.description : "",
      inputSchema
    }
  }

  // Tools registered before adoption are only visible when the page exposes
  // a list API (@mcp-b/global's listTools, or the polyfill's testing shim).
  const listedDescriptors = (): WebMcpToolDescriptor[] => {
    try {
      const raw =
        adopted?.listTools?.() ?? nav.modelContextTesting?.listTools?.()
      if (!Array.isArray(raw)) return []
      return raw
        .map((tool) => toDescriptor(tool as PageTool))
        .filter((d): d is WebMcpToolDescriptor => d !== null)
    } catch {
      return []
    }
  }

  const currentDescriptors = (): WebMcpToolDescriptor[] => {
    const byName = new Map<string, WebMcpToolDescriptor>()
    for (const descriptor of listedDescriptors()) {
      byName.set(descriptor.name, descriptor)
    }
    for (const tool of providedTools) {
      const d = toDescriptor(tool)
      if (d) byName.set(d.name, d)
    }
    for (const tool of registeredTools.values()) {
      const d = toDescriptor(tool)
      if (d) byName.set(d.name, d)
    }
    return [...byName.values()]
  }

  const announce = (requestId?: string) => {
    post({ kind: "tools-changed", requestId, tools: currentDescriptors() })
  }

  const scheduleAnnounce = () => {
    if (announceTimer !== null) return
    announceTimer = setTimeout(() => {
      announceTimer = null
      announce()
    }, ANNOUNCE_DEBOUNCE_MS)
  }

  const recordRegisterTool = (
    tool: PageTool,
    options?: { signal?: AbortSignal }
  ) => {
    if (!tool || typeof tool.name !== "string") return
    registeredTools.set(tool.name, tool)
    options?.signal?.addEventListener(
      "abort",
      () => {
        registeredTools.delete(tool.name)
        scheduleAnnounce()
      },
      { once: true }
    )
    scheduleAnnounce()
  }

  const recordProvideContext = (options?: { tools?: PageTool[] }) => {
    providedTools = Array.isArray(options?.tools) ? [...options.tools] : []
    scheduleAnnounce()
  }

  const adopt = (mc: ModelContextLike) => {
    adopted = mc
    const originalRegisterTool = mc.registerTool?.bind(mc)
    if (originalRegisterTool) {
      mc.registerTool = (tool, options) => {
        const out = originalRegisterTool(tool, options)
        recordRegisterTool(tool, options)
        return out
      }
    }
    const originalProvideContext = mc.provideContext?.bind(mc)
    if (originalProvideContext) {
      mc.provideContext = (options) => {
        const out = originalProvideContext(options)
        recordProvideContext(options)
        return out
      }
    }
    scheduleAnnounce()
  }

  const installRecorder = () => {
    recorder = {
      registerTool: (tool, options) => {
        recordRegisterTool(tool, options)
        // Deprecated-but-documented compat handle, mirroring the polyfill.
        return {
          unregister: () => {
            registeredTools.delete(tool.name)
            scheduleAnnounce()
          }
        }
      },
      provideContext: (options) => {
        recordProvideContext(options)
      }
    }
    // Installed on both surfaces: document.modelContext for pages written
    // against the current proposal, navigator.modelContext for pages that
    // gate registration on the legacy convention instead.
    for (const target of [doc, nav] as const) {
      try {
        Object.defineProperty(target, "modelContext", {
          value: recorder,
          configurable: true,
          writable: true
        })
      } catch {
        ;(target as { modelContext?: ModelContextLike }).modelContext = recorder
      }
    }
  }

  const detect = () => {
    if (watchedSurface) {
      // Already settled on a surface — only that one can trigger a change
      // (e.g. a page's own script replacing our recorder later).
      const current = watchedSurface()
      if (current && current !== recorder && current !== adopted) {
        adopt(current)
      }
      return
    }
    // document.modelContext takes priority (current proposal); a legacy
    // navigator.modelContext is only adopted when the page never set the
    // current-proposal surface.
    if (doc.modelContext) {
      watchedSurface = () => doc.modelContext
      adopt(doc.modelContext)
      return
    }
    if (nav.modelContext) {
      watchedSurface = () => nav.modelContext
      adopt(nav.modelContext)
      return
    }
    installRecorder()
    watchedSurface = () => doc.modelContext
  }

  const executePageTool = async (
    name: string,
    args: Record<string, unknown>
  ): Promise<WebMcpCallResultPayload> => {
    const tool =
      registeredTools.get(name) ?? providedTools.find((t) => t.name === name)
    try {
      if (tool?.execute) {
        return flattenCallToolResult(await tool.execute(args))
      }
      if (nav.modelContextTesting?.executeTool) {
        return flattenCallToolResult(
          await nav.modelContextTesting.executeTool(name, JSON.stringify(args))
        )
      }
      return {
        content: `Tool "${name}" is not callable: it was registered before the extension attached and the page exposes no execution API.`,
        isError: true
      }
    } catch (error) {
      return {
        content: error instanceof Error ? error.message : String(error),
        isError: true
      }
    }
  }

  const onWindowMessage = (event: MessageEvent) => {
    if (event.source !== win) return
    const data = event.data as {
      source?: string
      direction?: string
      kind?: string
      requestId?: string
      name?: string
      args?: Record<string, unknown>
    } | null
    if (
      !data ||
      data.source !== WEBMCP_BRIDGE_SOURCE ||
      data.direction !== "to-main"
    ) {
      return
    }
    if (data.kind === "list-tools") {
      detect()
      announce(data.requestId)
      return
    }
    if (
      data.kind === "call-tool" &&
      typeof data.name === "string" &&
      typeof data.requestId === "string"
    ) {
      const requestId = data.requestId
      void executePageTool(data.name, data.args ?? {}).then((result) => {
        post({ kind: "call-result", requestId, result })
      })
    }
  }

  win.addEventListener("message", onWindowMessage)
  detect()
  const pollTimer = setInterval(detect, POLL_INTERVAL_MS)

  return {
    dispose: () => {
      win.removeEventListener("message", onWindowMessage)
      clearInterval(pollTimer)
      if (announceTimer !== null) clearTimeout(announceTimer)
    }
  }
}
