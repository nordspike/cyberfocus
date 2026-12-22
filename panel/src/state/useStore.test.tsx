import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { memoryStorage } from "@/test/storage"

import { KEY, KEY_DAMAGED } from "./persist"
import { fresh, reduce } from "./reduce"
import type { State } from "./types"
import { useStore } from "./useStore"

const start = new Date(2026, 11, 7, 10).getTime()

function Probe(props: { storage: Storage | null; clock: () => number; kept?: (s: State) => void }) {
  const { state, note, dispatch } = useStore(props.storage, props.clock, props.kept)
  return (
    <div>
      <output data-testid="lines">{state.lines.map((l) => l.text).join("|")}</output>
      <output data-testid="view">{state.block?.view ?? "none"}</output>
      <output data-testid="note">{note ?? "none"}</output>
      <button onClick={() => dispatch({ t: "line/add", text: "Call the barber" })}>add</button>
      <button onClick={() => dispatch({ t: "block/start", goal: "Write the three price lines" })}>start</button>
    </div>
  )
}

function setup(storage: Storage | null = memoryStorage()) {
  const time = { now: start }
  render(<Probe storage={storage} clock={() => time.now} />)
  return { time, user: userEvent.setup() }
}

const from = (...texts: string[]) =>
  texts.reduce((s, text) => reduce(s, { t: "line/add", text }, start), fresh(start))
const otherTab = () => JSON.stringify(reduce(fresh(start), { t: "line/add", text: "From the other tab" }, start))
const wake = () => act(() => void document.dispatchEvent(new Event("visibilitychange")))

it("writes nothing before something changes, then saves each change", async () => {
  const store = memoryStorage()
  const { user } = setup(store)
  expect(store.getItem(KEY)).toBeNull()
  await user.click(screen.getByRole("button", { name: "add" }))
  expect(JSON.parse(store.getItem(KEY)!).lines).toHaveLength(1)
  expect(screen.getByTestId("note")).toHaveTextContent("none")
})

it("a change from another tab replaces the state", () => {
  const store = memoryStorage()
  setup(store)
  store.setItem(KEY, otherTab())
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: otherTab() })))
  expect(screen.getByTestId("lines")).toHaveTextContent("From the other tab")
})

it("takes the newest copy when an old event arrives late, and writes nothing over it", () => {
  const store = memoryStorage()
  setup(store)
  const newest = JSON.stringify(from("One", "Two", "Three"))
  // The other tab made three changes while this one was frozen. The event for the first arrives only now.
  store.setItem(KEY, newest)
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: JSON.stringify(from("One")) })))
  expect(screen.getByTestId("lines")).toHaveTextContent("One|Two|Three")
  expect(store.getItem(KEY)).toBe(newest)
})

it("builds its own change on what another tab saved meanwhile", async () => {
  const store = memoryStorage()
  const { user } = setup(store)
  // No event has arrived: this tab still shows nothing when its own change is made.
  store.setItem(KEY, JSON.stringify(from("One", "Two")))
  await user.click(screen.getByRole("button", { name: "add" }))
  expect(screen.getByTestId("lines")).toHaveTextContent("One|Two|Call the barber")
  expect(JSON.parse(store.getItem(KEY)!).lines).toHaveLength(3)
})

it("keeps a change it could not save when another tab's copy turns up", async () => {
  const store = memoryStorage()
  const { user } = setup(store)
  store.failWrites = true
  await user.click(screen.getByRole("button", { name: "add" }))
  store.failWrites = false
  store.setItem(KEY, otherTab())
  wake()
  expect(screen.getByTestId("lines")).toHaveTextContent("Call the barber")
})

it("ignores another tab's text when it cannot be read, and other keys", async () => {
  const store = memoryStorage()
  const { user } = setup(store)
  await user.click(screen.getByRole("button", { name: "add" }))
  const mine = store.getItem(KEY)!
  store.setItem(KEY, "{oops")
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: "{oops" })))
  expect(screen.getByTestId("lines")).toHaveTextContent("Call the barber")
  store.setItem(KEY, mine)
  store.setItem("something-else", otherTab())
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "something-else", newValue: otherTab() })))
  expect(screen.getByTestId("lines")).toHaveTextContent("Call the barber")
})

it("takes what another tab saved while this one slept", () => {
  const store = memoryStorage()
  setup(store)
  store.setItem(KEY, otherTab())
  wake()
  expect(screen.getByTestId("lines")).toHaveTextContent("From the other tab")
})

it("ticks when the page becomes visible", async () => {
  const { time, user } = setup()
  await user.click(screen.getByRole("button", { name: "start" }))
  expect(screen.getByTestId("view")).toHaveTextContent("work")
  time.now += 60 * 60_000
  wake()
  expect(screen.getByTestId("view")).toHaveTextContent("more")
})

it("says so when a save fails, and recovers when the next one works", async () => {
  const store = memoryStorage()
  const { user } = setup(store)
  store.failWrites = true
  await user.click(screen.getByRole("button", { name: "add" }))
  expect(screen.getByTestId("note")).toHaveTextContent("not-saved")
  store.failWrites = false
  await user.click(screen.getByRole("button", { name: "start" }))
  expect(screen.getByTestId("note")).toHaveTextContent("none")
  expect(JSON.parse(store.getItem(KEY)!).lines).toHaveLength(1)
})

it("starts empty and says so when the saved text is damaged", () => {
  const store = memoryStorage({ [KEY]: "{oops" })
  setup(store)
  expect(screen.getByTestId("note")).toHaveTextContent("damaged")
  expect(screen.getByTestId("lines")).toBeEmptyDOMElement()
  expect(store.getItem(KEY_DAMAGED)).toBe("{oops")
})

it("works for the session when the browser keeps nothing", async () => {
  const { user } = setup(null)
  expect(screen.getByTestId("note")).toHaveTextContent("no-storage")
  await user.click(screen.getByRole("button", { name: "add" }))
  expect(screen.getByTestId("lines")).toHaveTextContent("Call the barber")
  expect(screen.getByTestId("note")).toHaveTextContent("no-storage")
})

it("rolls what was saved to today on arrival, and files a block nobody came back to", () => {
  const yesterday = start - 24 * 60 * 60_000
  let s = reduce(fresh(yesterday), { t: "line/add", text: "Done yesterday" }, yesterday)
  s = reduce(s, { t: "line/add", text: "Still open" }, yesterday)
  s = reduce(s, { t: "line/tick", id: s.lines[0].id, done: true }, yesterday)
  s = reduce(s, { t: "block/start", goal: "Write the three price lines" }, yesterday)
  setup(memoryStorage({ [KEY]: JSON.stringify(s) }))
  expect(screen.getByTestId("lines")).toHaveTextContent(/^Still open$/)
  expect(screen.getByTestId("view")).toHaveTextContent("none")
})

it("hands on every change it saved, and nothing else", async () => {
  const store = memoryStorage()
  const kept: State[] = []
  render(<Probe storage={store} clock={() => start} kept={(s) => kept.push(s)} />)
  const user = userEvent.setup()
  expect(kept).toEqual([])
  await user.click(screen.getByRole("button", { name: "add" }))
  expect(kept).toHaveLength(1)
  expect(kept[0]).toEqual(JSON.parse(store.getItem(KEY)!))
  // A look that changes nothing is no change, and what another tab saved is that tab's to hand on.
  wake()
  store.setItem(KEY, otherTab())
  wake()
  expect(screen.getByTestId("lines")).toHaveTextContent("From the other tab")
  expect(kept).toHaveLength(1)
  // A change that could not be saved here is not handed on as if it were.
  store.failWrites = true
  await user.click(screen.getByRole("button", { name: "add" }))
  expect(screen.getByTestId("note")).toHaveTextContent("not-saved")
  expect(kept).toHaveLength(1)
})
