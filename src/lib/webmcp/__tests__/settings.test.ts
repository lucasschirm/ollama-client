import { beforeEach, describe, expect, it, vi } from "vitest"
import { STORAGE_KEYS } from "@/lib/constants"
import {
  getPlasmoStoredValue,
  setPlasmoStoredValue
} from "@/lib/plasmo-global-storage"
import { isWebMcpEnabled, setWebMcpEnabled } from "../settings"

describe("webmcp settings", () => {
  beforeEach(() => {
    vi.mocked(getPlasmoStoredValue).mockReset()
  })

  it("declares the expected key strings", () => {
    expect(STORAGE_KEYS.BROWSER.WEBMCP_ENABLED).toBe("browser-webmcp-enabled")
  })

  it("defaults to disabled when nothing is stored", async () => {
    vi.mocked(getPlasmoStoredValue).mockResolvedValue(undefined)
    await expect(isWebMcpEnabled()).resolves.toBe(false)
  })

  it("returns the stored value when present", async () => {
    vi.mocked(getPlasmoStoredValue).mockResolvedValue(true)
    await expect(isWebMcpEnabled()).resolves.toBe(true)
  })

  it("persists via the storage wrapper", async () => {
    await setWebMcpEnabled(true)
    expect(setPlasmoStoredValue).toHaveBeenCalledWith(
      STORAGE_KEYS.BROWSER.WEBMCP_ENABLED,
      true
    )
  })
})
