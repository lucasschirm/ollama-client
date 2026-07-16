import { defineContentScript } from "wxt/utils/define-content-script"

export default defineContentScript({
  matches: ["<all_urls>"],
  runAt: "document_start",
  async main() {
    const { initWebMcpRelay } = await import("@/contents/webmcp-relay")
    await initWebMcpRelay()
  }
})
