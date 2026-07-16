import "webextension-polyfill"

import { registerMessageRouter } from "@/background/message-router"
import { registerPortRouter } from "@/background/port-router"
import { initializeBackgroundStartup } from "@/background/startup"
import { getToolRegistry } from "@/lib/tools"
import { registerWebMcpTabLifecycle } from "@/lib/webmcp/tab-lifecycle"

initializeBackgroundStartup()
registerPortRouter()
registerMessageRouter()

// WebMCP: keep per-tab page-tool state in sync with tab/URL changes and
// re-list tools for the newly active tab on the next turn.
registerWebMcpTabLifecycle(() => {
  getToolRegistry().invalidate()
})
