/**
 * A tool a page registered on navigator.modelContext (WebMCP), reduced to the
 * structured-clone-safe metadata that crosses the MAIN-world -> content-script
 * -> background boundary. The execute function never leaves the page.
 */
export interface WebMcpToolDescriptor {
  name: string
  description: string
  inputSchema?: Record<string, unknown>
}

/** A page-tool call result flattened to the extension's ToolResult shape. */
export interface WebMcpCallResultPayload {
  content: string
  isError: boolean
}

/**
 * Namespace tag on every window.postMessage exchanged between the MAIN-world
 * bridge and the ISOLATED relay. Messages also carry `direction`
 * ("from-main" | "to-main") and a `kind` discriminator.
 */
export const WEBMCP_BRIDGE_SOURCE = "olc-webmcp"
