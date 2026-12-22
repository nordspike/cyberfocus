import { expect, it } from "vitest"

import { APP_URL, carryLink, settle, take } from "./carry"
import { KEY, parse, save } from "./persist"
import { fresh, reduce } from "./reduce"
import type { Answer, Ask } from "@/api/program"
import { fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"

const now = new Date(2026, 11, 8, 10).getTime()
const held = reduce(fresh(now), { t: "line/add", text: "Finish the proposal: 100% & done?" }, now)

it("turns the state into a link to the app, and the app takes it", () => {
  const link = carryLink(held)
  expect(link.startsWith(`${APP_URL}#take=`)).toBe(true)
  const store = memoryStorage()
  expect(take(store, new URL(link).hash)).toBe("taken")
  expect(parse(store.getItem(KEY)!)).toEqual(held)
})

it("takes over an app that holds nothing yet, even with the keys switched off", () => {
  const store = memoryStorage()
  save(store, { ...fresh(now), keys: false })
  expect(take(store, new URL(carryLink(held)).hash)).toBe("taken")
  expect(parse(store.getItem(KEY)!)?.lines).toHaveLength(1)
})

it("keeps what the app already holds, and text it cannot read", () => {
  const store = memoryStorage()
  const own = reduce(fresh(now), { t: "line/add", text: "The app's own line" }, now)
  save(store, own)
  expect(take(store, new URL(carryLink(held)).hash)).toBe("kept")
  expect(parse(store.getItem(KEY)!)).toEqual(own)
  store.setItem(KEY, "{not json")
  expect(take(store, new URL(carryLink(held)).hash)).toBe("kept")
  expect(store.getItem(KEY)).toBe("{not json")
})

it("says unread for a link it cannot read, and nothing when there is no such link", () => {
  const store = memoryStorage()
  expect(take(store, "#take=%7Bbad")).toBe("unread")
  expect(take(store, "#take=%E0%A4%A")).toBe("unread")
  expect(take(store, "")).toBeNull()
  expect(take(store, "#block")).toBeNull()
  expect(take(null, new URL(carryLink(held)).hash)).toBeNull()
  expect(store.getItem(KEY)).toBeNull()
})

it("never takes a running block: a link cannot close the list", () => {
  const running = reduce(held, { t: "block/start", goal: "Write the offer" }, now)
  expect(running.block).not.toBeNull()
  const store = memoryStorage()
  expect(take(store, new URL(carryLink(running)).hash)).toBe("taken")
  expect(parse(store.getItem(KEY)!)).toEqual({ ...running, block: null })
})

const running = reduce(held, { t: "block/start", goal: "Write the three price lines" }, now)

it("takes up what the program kept in a page that holds nothing, without a running block", async () => {
  for (const own of [null, { ...fresh(now), keys: false }]) {
    const program = fakeProgram()
    program.kept = JSON.parse(JSON.stringify(running))
    const store = memoryStorage()
    if (own) save(store, own)
    expect(await settle(store, program.ask, now)).toBe("moved")
    expect(parse(store.getItem(KEY)!)).toEqual({ ...running, block: null })
    expect(program.sent("/api/state")).toEqual([])
  }
})

it("keeps what the page holds, and hands that over as it loads only while the program holds no copy", async () => {
  const program = fakeProgram()
  const store = memoryStorage()
  const own = reduce(fresh(now), { t: "line/add", text: "The window's own line" }, now)
  save(store, own)
  expect(await settle(store, program.ask, now)).toBeNull()
  expect(parse(store.getItem(KEY)!)).toEqual(own)
  expect(program.sent("/api/state")).toEqual([{ state: own }])
  // A copy is there, and it may be the newer one, from another window: a page that only loads never writes over it.
  const newer = JSON.parse(JSON.stringify(held))
  program.kept = newer
  program.calls.length = 0
  expect(await settle(store, program.ask, now)).toBeNull()
  expect(parse(store.getItem(KEY)!)).toEqual(own)
  expect(program.sent("/api/state")).toEqual([])
  expect(program.kept).toBe(newer)
})

it("gives the program a moment to answer, and changes nothing once the page went on without it", async () => {
  const store = memoryStorage()
  const sent: unknown[] = []
  let answer: (a: Answer) => void = () => {}
  const slow: Ask = (_, body) => {
    if (body !== undefined) sent.push(body)
    return new Promise((done) => (answer = done))
  }
  expect(await settle(store, slow, now, 20)).toBeNull()
  // The page is on the screen by now, and a line was written into it.
  const mine = reduce(fresh(now), { t: "line/add", text: "Written meanwhile" }, now)
  save(store, mine)
  for (const state of [JSON.parse(JSON.stringify(held)), null]) {
    answer({ ok: true, status: 200, data: { state } })
    await new Promise((done) => setTimeout(done, 5))
    expect(parse(store.getItem(KEY)!)).toEqual(mine)
    expect(sent).toEqual([])
  }
})

it("hands over what the first page there is starts with, so the program holds a copy", async () => {
  const program = fakeProgram()
  const store = memoryStorage()
  expect(await settle(store, program.ask, now)).toBeNull()
  expect(store.getItem(KEY)).toBeNull()
  expect(program.sent("/api/state")).toEqual([{ state: fresh(now) }])
})

it("leaves alone what it cannot read, and a copy that holds nothing", async () => {
  // The page's own text: nothing is asked, nothing is sent over it.
  const program = fakeProgram()
  program.kept = JSON.parse(JSON.stringify(held))
  const store = memoryStorage({ [KEY]: "{not json" })
  expect(await settle(store, program.ask, now)).toBeNull()
  expect(store.getItem(KEY)).toBe("{not json")
  expect(program.calls).toEqual([])
  // The program's copy: written by a later version, or empty. It is neither taken nor written over.
  // Nor is a copy that holds a running block and nothing else: a block is never taken.
  const onlyBlock = reduce(fresh(now), { t: "block/start", goal: "Write the three price lines" }, now)
  for (const kept of [{ v: 2, lines: "new" }, JSON.parse(JSON.stringify(fresh(now))), JSON.parse(JSON.stringify(onlyBlock))]) {
    const other = fakeProgram()
    other.kept = kept
    const empty = memoryStorage()
    expect(await settle(empty, other.ask, now)).toBeNull()
    expect(empty.getItem(KEY)).toBeNull()
    expect(other.sent("/api/state")).toEqual([])
  }
})

it("does nothing without a program or a store, or when the program does not answer", async () => {
  const program = fakeProgram()
  program.kept = JSON.parse(JSON.stringify(held))
  expect(await settle(memoryStorage(), null, now)).toBeNull()
  expect(await settle(null, program.ask, now)).toBeNull()
  expect(program.calls).toEqual([])
  program.down = true
  const store = memoryStorage()
  expect(await settle(store, program.ask, now)).toBeNull()
  expect(store.getItem(KEY)).toBeNull()
  // A page that holds something still loads when its copy cannot be handed over.
  save(store, held)
  expect(await settle(store, program.ask, now)).toBeNull()
  expect(parse(store.getItem(KEY)!)).toEqual(held)
})
