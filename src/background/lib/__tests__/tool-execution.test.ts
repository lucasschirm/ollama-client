import { beforeEach, describe, expect, it, vi } from "vitest"

const grantStore = vi.hoisted(() => new Map<string, unknown>())

vi.mock("@/lib/plasmo-global-storage", () => ({
  getPlasmoStoredValue: vi.fn(async (key: string) => grantStore.get(key)),
  setPlasmoStoredValue: vi.fn(async (key: string, value: unknown) => {
    grantStore.set(key, value)
  })
}))

import type { ToolDefinition, ToolResult } from "@/lib/tools"
import { ToolRegistry } from "@/lib/tools"
import { addAlwaysGrant } from "@/lib/tools/approval/approval-grants"
import {
  clearPendingConfirmations,
  resolveToolConfirmation
} from "../tool-confirmation-registry"
import { prepareToolCall, runPreparedToolCall } from "../tool-execution"
import { addSessionGrant, clearSessionGrants } from "../tool-session-grants"

/**
 * Regression coverage for the final-review finding that "always allow" /
 * session grants for per-origin tool sources (WebMCP page tools) were not
 * origin-scoped: the same tool name provided by two different websites must
 * not share a grant. `prepareToolCall`/`runPreparedToolCall` are the shared
 * seam every native/non-native tool loop routes through, so this is tested
 * directly against them rather than through a full streaming loop.
 */

const registryWithOrigin = (
  name: string,
  origin: string | undefined,
  run: (args: Record<string, unknown>) => Promise<ToolResult> = async () => ({
    content: "ran"
  })
): ToolRegistry => {
  const definition: ToolDefinition = {
    name,
    description: "",
    parameters: { type: "object", properties: {} },
    risk: "high",
    origin
  }
  const reg = new ToolRegistry()
  reg.register({
    id: "test",
    listTools: () => [definition],
    callTool: (_name, args) => run(args)
  })
  return reg
}

describe("prepareToolCall origin scoping", () => {
  beforeEach(() => {
    grantStore.clear()
    clearSessionGrants()
  })

  it("does not leak an always-allow grant from one origin to another", async () => {
    await addAlwaysGrant("shared_tool", "https://good.example")

    const grantedRegistry = registryWithOrigin(
      "shared_tool",
      "https://good.example"
    )
    const granted = await prepareToolCall(grantedRegistry, {
      id: "c1",
      name: "shared_tool",
      arguments: {}
    })
    expect(granted.requiresConfirmation).toBe(false)

    // Same tool name, different origin: the grant must not apply.
    const otherRegistry = registryWithOrigin(
      "shared_tool",
      "https://evil.example"
    )
    const notGranted = await prepareToolCall(otherRegistry, {
      id: "c2",
      name: "shared_tool",
      arguments: {}
    })
    expect(notGranted.requiresConfirmation).toBe(true)
  })

  it("does not leak a session grant from one origin to another", async () => {
    addSessionGrant("s1", "shared_tool", "https://good.example")

    const grantedRegistry = registryWithOrigin(
      "shared_tool",
      "https://good.example"
    )
    const granted = await prepareToolCall(
      grantedRegistry,
      { id: "c1", name: "shared_tool", arguments: {} },
      undefined,
      { sessionId: "s1" }
    )
    expect(granted.requiresConfirmation).toBe(false)

    const otherRegistry = registryWithOrigin(
      "shared_tool",
      "https://evil.example"
    )
    const notGranted = await prepareToolCall(
      otherRegistry,
      { id: "c2", name: "shared_tool", arguments: {} },
      undefined,
      { sessionId: "s1" }
    )
    expect(notGranted.requiresConfirmation).toBe(true)
  })

  it("carries the definition's origin onto the prepared call", async () => {
    const registry = registryWithOrigin("shared_tool", "https://good.example")
    const prepared = await prepareToolCall(registry, {
      id: "c1",
      name: "shared_tool",
      arguments: {}
    })
    expect(prepared.origin).toBe("https://good.example")
  })

  it("leaves origin undefined for single-origin sources", async () => {
    const registry = registryWithOrigin("shared_tool", undefined)
    const prepared = await prepareToolCall(registry, {
      id: "c1",
      name: "shared_tool",
      arguments: {}
    })
    expect(prepared.origin).toBeUndefined()
  })
})

describe("runPreparedToolCall origin-scoped confirmation", () => {
  beforeEach(() => {
    grantStore.clear()
    clearSessionGrants()
    clearPendingConfirmations()
  })

  it("persists an always-allow grant scoped to the call's origin", async () => {
    const registry = registryWithOrigin("shared_tool", "https://good.example")
    const prepared = await prepareToolCall(registry, {
      id: "c1",
      name: "shared_tool",
      arguments: {}
    })
    expect(prepared.requiresConfirmation).toBe(true)

    const promise = runPreparedToolCall(prepared, registry, {})
    resolveToolConfirmation("c1", true, "always")
    await promise

    // Approved and persisted for the origin that was actually confirmed...
    const grantedRegistry = registryWithOrigin(
      "shared_tool",
      "https://good.example"
    )
    const stillGranted = await prepareToolCall(grantedRegistry, {
      id: "c2",
      name: "shared_tool",
      arguments: {}
    })
    expect(stillGranted.requiresConfirmation).toBe(false)

    // ...but not for a different origin serving the same tool name.
    const otherRegistry = registryWithOrigin(
      "shared_tool",
      "https://evil.example"
    )
    const stillRequiresConfirmation = await prepareToolCall(otherRegistry, {
      id: "c3",
      name: "shared_tool",
      arguments: {}
    })
    expect(stillRequiresConfirmation.requiresConfirmation).toBe(true)
  })
})
