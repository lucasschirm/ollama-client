import { browser } from "@/lib/browser-api"
import { listWebMcpToolsInTab } from "./call-page-tool"
import {
  clearWebMcpTab,
  getAllWebMcpTabEntries,
  getWebMcpTabEntry,
  onWebMcpRegistryChange,
  setWebMcpTabTools
} from "./tab-registry"

/**
 * Keeps the per-tab WebMCP registry honest against browser state:
 * - tab closed            -> drop its tools
 * - tab navigates/reloads -> drop its tools (fresh page re-announces itself)
 * - SPA route change      -> drop, then ask the still-alive page to re-list
 * - active tab switches   -> onChange so the ToolRegistry cache re-lists,
 *                             but only when at least one tab currently has
 *                             WebMCP tools registered — otherwise this would
 *                             invalidate the shared registry cache for every
 *                             user on every tab switch, WebMCP on or off.
 *
 * `onChange` should invalidate the process-wide ToolRegistry definition
 * cache (wired in src/background/index.ts).
 */

const SPA_RELIST_DELAY_MS = 750

export const registerWebMcpTabLifecycle = (onChange: () => void): void => {
  onWebMcpRegistryChange(onChange)

  browser.tabs.onRemoved.addListener((tabId) => {
    clearWebMcpTab(tabId)
  })

  browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    const navigated =
      typeof changeInfo.url === "string" || changeInfo.status === "loading"
    if (!navigated) return
    const hadEntry = getWebMcpTabEntry(tabId) !== undefined
    clearWebMcpTab(tabId)
    // history.pushState fires onUpdated with a url but never reloads the
    // page, so the relay won't re-announce on its own. Ask it what the page
    // still exposes; on a real navigation this send just fails quietly and
    // the fresh content script announces instead.
    if (hadEntry && typeof changeInfo.url === "string") {
      const nextUrl = changeInfo.url
      setTimeout(() => {
        listWebMcpToolsInTab(tabId)
          .then((tools) => {
            if (tools) setWebMcpTabTools(tabId, nextUrl, tools)
          })
          .catch(() => {})
      }, SPA_RELIST_DELAY_MS)
    }
  })

  browser.tabs.onActivated.addListener(() => {
    // No tab has ever announced WebMCP tools — skip the cache invalidation
    // rather than pay it on every tab switch for users who never hit WebMCP.
    // Any actual registry mutation already invalidates via
    // onWebMcpRegistryChange above, so once a tab has tools this still fires.
    if (getAllWebMcpTabEntries().length > 0) onChange()
  })
}
