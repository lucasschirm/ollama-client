import { defineUnlistedScript } from "wxt/utils/define-unlisted-script"
import { initWebMcpMainWorldBridge } from "@/lib/webmcp/main-world-bridge"

export default defineUnlistedScript(() => {
  initWebMcpMainWorldBridge()
})
