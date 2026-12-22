import { expect, it } from "vitest"

import { memoryStorage } from "@/test/storage"

import { KEY, KEY_DAMAGED, load, parse, save } from "./persist"
import { fresh, reduce } from "./reduce"
import type { State } from "./types"

const now = new Date(2026, 11, 7, 10).getTime()
const withBlock = (): State => {
  let s = reduce(fresh(now), { t: "line/add", text: "Finish the proposal draft" }, now)
  s = reduce(s, { t: "block/start", goal: "Write the three price lines" }, now)
  s = reduce(s, { t: "block/view", view: "break" }, now + 60_000)
  return s
}

it("round-trips a state with a running block", () => {
  const store = memoryStorage()
  const s = withBlock()
  expect(save(store, s)).toBe(true)
  expect(load(store, now)).toEqual({ state: s, note: null })
})

it("reads a state saved before the rests existed as slow breathing, and refuses a rest it does not know", () => {
  const { rest, ...before } = withBlock()
  expect(rest).toBe("breathe")
  expect(parse(JSON.stringify(before))).toEqual(withBlock())
  expect(parse(JSON.stringify({ ...before, rest: "rounds" }))?.rest).toBe("rounds")
  expect(parse(JSON.stringify({ ...before, rest: "nap" }))).toBeNull()
})

it("starts fresh, with no note, when nothing was ever saved", () => {
  expect(load(memoryStorage(), now)).toEqual({ state: fresh(now), note: null })
})

it("refuses a newer version, a line without text, an unknown view and a doubled id", () => {
  const good = withBlock()
  type Draft = { v: number; theme?: string; lines: Record<string, unknown>[]; block: Record<string, unknown> }
  const edit = (change: (s: Draft) => void) => {
    const copy = JSON.parse(JSON.stringify(good)) as Draft
    change(copy)
    return JSON.stringify(copy)
  }
  expect(parse(JSON.stringify(good))).toEqual(good)
  expect(parse(edit((s) => (s.v = 2)))).toBeNull()
  expect(parse(edit((s) => (s.lines[0].text = "")))).toBeNull()
  expect(parse(edit((s) => delete s.lines[0].done))).toBeNull()
  expect(parse(edit((s) => (s.block.view = "nap")))).toBeNull()
  expect(parse(edit((s) => s.lines.push({ ...s.lines[0] })))).toBeNull()
  expect(parse("[]")).toBeNull()
  expect(parse("null")).toBeNull()
})

it("keeps unreadable text aside and starts fresh", () => {
  const store = memoryStorage({ [KEY]: "{oops" })
  expect(load(store, now)).toEqual({ state: fresh(now), note: "damaged" })
  expect(store.getItem(KEY_DAMAGED)).toBe("{oops")
  expect(store.getItem(KEY)).toBe("{oops")
})

it("works without storage and says so", () => {
  expect(load(null, now)).toEqual({ state: fresh(now), note: "no-storage" })
  expect(save(null, fresh(now))).toBe(false)
  const blocked = memoryStorage()
  blocked.getItem = () => {
    throw new DOMException("Access is denied.", "SecurityError")
  }
  expect(load(blocked, now).note).toBe("no-storage")
})

it("reports a write that throws", () => {
  const store = memoryStorage()
  store.failWrites = true
  expect(save(store, fresh(now))).toBe(false)
})

it("refuses a block without its clock or its end stamp, and a record it cannot read", () => {
  const running = withBlock()
  const ended = reduce(reduce(running, { t: "block/view", view: "end" }, now + 120_000), { t: "block/stop", end: "wired" }, now + 180_000)
  type Draft = { block: Record<string, unknown>; blocks: Record<string, unknown>[] }
  const edit = (from: State, change: (s: Draft) => void) => {
    const copy = JSON.parse(JSON.stringify(from)) as Draft
    change(copy)
    return JSON.stringify(copy)
  }
  expect(parse(JSON.stringify(ended))).toEqual(ended)
  expect(parse(edit(running, (s) => delete s.block.t0))).toBeNull()
  expect(parse(edit(running, (s) => delete s.block.endAt))).toBeNull()
  expect(parse(edit(ended, (s) => (s.blocks[0].end = "napped")))).toBeNull()
  expect(parse(edit(ended, (s) => delete s.blocks[0].min))).toBeNull()
})

it("still reads what was saved while there was a white theme, and what is saved now that there is none", () => {
  const now = withBlock()
  const then = JSON.stringify({ ...now, theme: "white" })
  expect(parse(then)?.lines).toEqual(now.lines)
  expect(parse(then)?.blocks).toEqual(now.blocks)
  expect(parse(JSON.stringify(now))).toEqual(now)
  expect("theme" in now).toBe(false)
})
