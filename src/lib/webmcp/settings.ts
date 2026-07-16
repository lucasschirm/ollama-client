import { STORAGE_KEYS } from "@/lib/constants"
import {
  getPlasmoStoredValue,
  setPlasmoStoredValue
} from "@/lib/plasmo-global-storage"

export const DEFAULT_WEBMCP_ENABLED = false

/** User opt-in gate for page-provided WebMCP tools. Default off. */
export const isWebMcpEnabled = async (): Promise<boolean> =>
  (await getPlasmoStoredValue<boolean>(STORAGE_KEYS.BROWSER.WEBMCP_ENABLED)) ??
  DEFAULT_WEBMCP_ENABLED

export const setWebMcpEnabled = async (enabled: boolean): Promise<void> => {
  await setPlasmoStoredValue(STORAGE_KEYS.BROWSER.WEBMCP_ENABLED, enabled)
}
