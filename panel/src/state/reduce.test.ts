import { expect, it } from "vitest"

import { fresh, reduce } from "./reduce"
import type { State } from "./types"

const at = (h: number, d = 7) => new Date(2026, 11, d, h).getTime()
const add = (s: State, text: string, now = at(10)) => reduce(s, { t: "line/add", text }, now)
const three = () =>
  add(add(add(fresh(at(9)), "Finish the proposal draft"), "Answer the four review requests"), "Call the barber")

it("starts empty, black, with the single keys on", () => {
  expect(fresh(at(9))).toEqual({
    v: 1,
    day: "2026-12-07",
    seq: 0,
    lines: [],
    block: null,
    blocks: [],
    music: [],
    keys: true,
    rest: "breathe",
  })
})

it("remembers the rest he picks, and starts a running break's clock over at that rest's length", () => {
  const picked = reduce(fresh(at(9)), { t: "rest", rest: "rounds" }, at(9))
  expect(picked.rest).toBe("rounds")
  expect(reduce(picked, { t: "rest", rest: "rounds" }, at(9))).toBe(picked)
  let s = reduce(picked, { t: "block/start", goal: "Write the three price lines" }, at(10))
  s = reduce(s, { t: "block/view", view: "break" }, at(10))
  expect(s.block?.breakEnd).toBe(at(10) + 5 * 60_000)
  s = reduce(s, { t: "rest", rest: "nsdr" }, at(10) + 2 * 60_000)
  expect(s.rest).toBe("nsdr")
  expect(s.block).toMatchObject({ view: "break", breaks: 1, breakEnd: at(10) + 13 * 60_000 })
  // The next break starts at the length of the rest he left it on.
  s = reduce(s, { t: "block/view", view: "work" }, at(10) + 3 * 60_000)
  s = reduce(s, { t: "block/view", view: "break" }, at(10) + 20 * 60_000)
  expect(s.block?.breakEnd).toBe(at(10) + 31 * 60_000)
})

it("adds a cleaned line, and refuses an empty one and a fourth", () => {
  const s = add(fresh(at(9)), "  Finish the\n proposal   draft ")
  expect(s.lines).toEqual([{ id: "l1", text: "Finish the proposal draft", done: false, since: "2026-12-07" }])
  expect(add(s, "   ")).toBe(s)
  const full = three()
  expect(full.lines.map((l) => l.id)).toEqual(["l1", "l2", "l3"])
  expect(add(full, "A fourth")).toBe(full)
})

it("cuts a line at 80 characters", () => {
  expect(add(fresh(at(9)), "x".repeat(200)).lines[0].text).toHaveLength(80)
})

it("ticks, reorders by ids, and ignores an order that is not the same set", () => {
  let s = three()
  s = reduce(s, { t: "line/tick", id: "l2", done: true }, at(10))
  expect(s.lines.map((l) => l.done)).toEqual([false, true, false])
  s = reduce(s, { t: "line/order", ids: ["l3", "l1", "l2"] }, at(10))
  expect(s.lines.map((l) => l.id)).toEqual(["l3", "l1", "l2"])
  expect(reduce(s, { t: "line/order", ids: ["l3", "l1"] }, at(10))).toBe(s)
  expect(reduce(s, { t: "line/order", ids: ["l3", "l1", "l1"] }, at(10))).toBe(s)
  expect(reduce(s, { t: "line/order", ids: ["l3", "l1", "l9"] }, at(10))).toBe(s)
})

it("removes a line and restores it at its old place", () => {
  const s = three()
  const gone = s.lines[1]
  const without = reduce(s, { t: "line/remove", id: "l2" }, at(10))
  expect(without.lines.map((l) => l.id)).toEqual(["l1", "l3"])
  const back = reduce(without, { t: "line/restore", line: gone, at: 1 }, at(10))
  expect(back.lines.map((l) => l.id)).toEqual(["l1", "l2", "l3"])
  expect(reduce(back, { t: "line/restore", line: gone, at: 1 }, at(10))).toBe(back)
})

it("never gives a new line the id of a removed one", () => {
  const s = add(reduce(three(), { t: "line/remove", id: "l3" }, at(10)), "Book the dentist")
  expect(s.lines.map((l) => l.id)).toEqual(["l1", "l2", "l4"])
})

it("rolls the day: ticked lines go, open lines stay with their first day", () => {
  const s = reduce(three(), { t: "line/tick", id: "l1", done: true }, at(20))
  const next = reduce(s, { t: "tick" }, at(9, 8))
  expect(next.day).toBe("2026-12-08")
  expect(next.lines.map((l) => [l.id, l.since])).toEqual([
    ["l2", "2026-12-07"],
    ["l3", "2026-12-07"],
  ])
  expect(add(next, "Send the invoice", at(9, 8)).lines[2].since).toBe("2026-12-08")
})

it("returns the same object when nothing changes", () => {
  const s = three()
  expect(reduce(s, { t: "tick" }, at(10))).toBe(s)
  expect(reduce(s, { t: "line/tick", id: "l1", done: false }, at(10))).toBe(s)
  expect(reduce(s, { t: "line/tick", id: "nope", done: true }, at(10))).toBe(s)
  expect(reduce(s, { t: "line/remove", id: "nope" }, at(10))).toBe(s)
  expect(reduce(s, { t: "keys", on: true }, at(10))).toBe(s)
})

it("sets the keys", () => {
  const s = reduce(three(), { t: "keys", on: false }, at(10))
  expect(s.keys).toBe(false)
  expect(s.lines).toHaveLength(3)
})

const MINUTE = 60_000
const started = (h = 10) => reduce(three(), { t: "block/start", goal: "Write the three price lines" }, at(h))

it("starts one block at a time, and none on a step that is too short", () => {
  const s = started()
  expect(s.block?.goal).toBe("Write the three price lines")
  expect(reduce(s, { t: "block/start", goal: "Another one" }, at(10))).toBe(s)
  const idle = three()
  expect(reduce(idle, { t: "block/start", goal: "abc" }, at(10))).toBe(idle)
})

it("files a stopped block under the day it started", () => {
  const s = reduce(started(), { t: "block/stop", end: "clear and quiet" }, at(10) + 42 * MINUTE)
  expect(s.block).toBeNull()
  expect(s.blocks).toEqual([
    {
      day: "2026-12-07",
      started: at(10),
      min: 42,
      steps: 1,
      breaks: 0,
      end: "clear and quiet",
      goal: "Write the three price lines",
      ended: at(10) + 42 * MINUTE,
      len: 60,
    },
  ])
})

it("calls a block that was stopped without a word ended early", () => {
  expect(reduce(started(), { t: "block/stop" }, at(10) + 5 * MINUTE).blocks[0]).toMatchObject({
    min: 5,
    end: "ended early",
  })
})

it("moves through the views and reaches the mark by the clock", () => {
  let s = reduce(started(), { t: "block/view", view: "break" }, at(10) + 20 * MINUTE)
  expect(s.block).toMatchObject({ view: "break", breaks: 1 })
  s = reduce(s, { t: "block/break", min: 2 }, at(10) + 21 * MINUTE)
  expect(s.block?.breakEnd).toBe(at(10) + 23 * MINUTE)
  s = reduce(s, { t: "block/view", view: "work" }, at(11) + MINUTE)
  expect(s.block?.view).toBe("more")
  s = reduce(s, { t: "block/step", text: "One more small thing" }, at(11) + MINUTE)
  expect(s.block).toMatchObject({ view: "work", len: 75, steps: 2, goal: "One more small thing" })
  expect(reduce(s, { t: "tick" }, at(11) + 2 * MINUTE)).toBe(s)
  expect(reduce(s, { t: "tick" }, at(11) + 16 * MINUTE).block?.view).toBe("more")
})

it("keeps a block that is worked across midnight", () => {
  const s = reduce(three(), { t: "block/start", goal: "Write the three price lines" }, at(23) + 30 * MINUTE)
  const after = reduce(s, { t: "tick" }, at(0, 8) + 10 * MINUTE)
  expect(after.day).toBe("2026-12-08")
  expect(after.block?.view).toBe("work")
})

it("files a block left open overnight and rolls the lines", () => {
  const s = reduce(started(21), { t: "line/tick", id: "l1", done: true }, at(21))
  const next = reduce(s, { t: "tick" }, at(9, 8))
  expect(next.block).toBeNull()
  // It ended where its clock stopped, at the mark: not at the moment it was filed, the morning after.
  expect(next.blocks).toEqual([
    {
      day: "2026-12-07",
      started: at(21),
      min: 60,
      steps: 1,
      breaks: 0,
      end: "left open",
      goal: "Write the three price lines",
      ended: at(22),
      len: 60,
    },
  ])
  expect(next.day).toBe("2026-12-08")
  expect(next.lines.map((l) => l.id)).toEqual(["l2", "l3"])
})

it("ignores the block's actions when no block runs", () => {
  const s = three()
  expect(reduce(s, { t: "block/stop" }, at(10))).toBe(s)
  expect(reduce(s, { t: "block/view", view: "break" }, at(10))).toBe(s)
  expect(reduce(s, { t: "block/step", text: "x" }, at(10))).toBe(s)
  expect(reduce(s, { t: "block/break", min: 2 }, at(10))).toBe(s)
})

it("files an end question nobody answered at the minute End was pressed", () => {
  const asked = reduce(started(), { t: "block/view", view: "end" }, at(10) + 5 * MINUTE)
  const later = reduce(asked, { t: "tick" }, at(10) + 121 * MINUTE)
  expect(later.block).toBeNull()
  expect(later.blocks).toEqual([expect.objectContaining({ min: 5, end: "left open" })])
})

it("brings no line back into a full list", () => {
  const full = three()
  const gone = { id: "l9", text: "Removed earlier", done: false, since: "2026-12-07" }
  expect(reduce(full, { t: "line/restore", line: gone, at: 0 }, at(10))).toBe(full)
})
