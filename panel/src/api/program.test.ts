import { afterEach, expect, it, vi } from "vitest"

import { realAsk } from "./program"

afterEach(() => vi.unstubAllGlobals())

it("has the browser finish a change after the window is gone only when the window is going, and only when it fits", async () => {
  const sent: RequestInit[] = []
  vi.stubGlobal("fetch", async (_path: string, init: RequestInit) => {
    sent.push(init)
    return { ok: true, status: 200, json: async () => ({}) }
  })
  await realAsk("/api/notes", { text: "a" })
  await realAsk("/api/notes", { text: "a" }, true)
  // 40,000 letters of two bytes each: more than the browser lets a closing window send.
  await realAsk("/api/notes", { text: "õ".repeat(40_000) }, true)
  await realAsk("/api/notes", undefined, true)
  expect(sent.map((init) => init.keepalive)).toEqual([false, true, false, false])
})
