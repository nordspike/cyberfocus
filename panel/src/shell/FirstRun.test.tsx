import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import type { Status } from "@/api/program"
import { KEY } from "@/state/persist"
import { fresh } from "@/state/reduce"
import type { State } from "@/state/types"
import { fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"
import type { Team } from "@/team/Notice"

// Tuesday 8 December 2026, 10:00.
const start = new Date(2026, 11, 8, 10).getTime()

const FIRM: Team = { name: "Näide OÜ", contact: "info@naide.ee", notice: 2, en: "Notice.", et: "Teade.", acked: false, tasks: false }

function setup(over: Partial<Status> = {}, state?: Partial<State>, session = memoryStorage(), hash = "") {
  const program = fakeProgram({ now: start, ...over })
  window.location.hash = hash
  const storage = memoryStorage(state ? { [KEY]: JSON.stringify({ ...fresh(start), ...state }) } : {})
  const view = render(<App storage={storage} session={session} clock={() => start} ask={program.ask} />)
  return { program, storage, session, user: userEvent.setup(), ...view }
}

const saved = (storage: Storage) => JSON.parse(storage.getItem(KEY) ?? "{}") as State
const line = (text: string) => ({ id: "l1", text, done: false, since: "2026-12-08" })

it("after the first run, tours four real parts of Today and starts the first block at the last stop", async () => {
  const { storage, user } = setup({ fresh: true })
  await user.click(await screen.findByRole("button", { name: "Start without it" }))
  let tour = await screen.findByRole("dialog", { name: "What closes" })
  expect(tour).toHaveTextContent("1 of 4")
  expect(within(tour).getByRole("button", { name: /Next/ })).toHaveFocus()
  // The lit part is a real one: the tour names it, and moves it into view.
  expect(document.querySelector("[data-tour=closed]")).toBeInTheDocument()
  await user.keyboard("{Enter}")
  tour = screen.getByRole("dialog", { name: "Today's steps" })
  expect(tour).toHaveTextContent("2 of 4")
  await user.keyboard("{Enter}")
  expect(screen.getByRole("dialog", { name: "Every screen" })).toHaveTextContent("3 of 4")
  await user.keyboard("{Enter}")
  tour = screen.getByRole("dialog", { name: "Start" })
  expect(tour).toHaveTextContent("4 of 4")
  expect(document.getElementById("start-block")).toBeInTheDocument()
  await user.keyboard("{Enter}")
  const block = await screen.findByRole("dialog", { name: "Block" })
  expect(within(block).getByText("0 of 60 min")).toBeInTheDocument()
  expect(await screen.findByRole("heading", { level: 1, name: "Deep work" })).toBeInTheDocument()
  // A new install starts its blocks as it opens, from here on.
  expect(saved(storage).auto).toBe(true)
})

it("leaves the tour with Escape: no block, and Today as it was", async () => {
  const { user } = setup({ fresh: true })
  await user.click(await screen.findByRole("button", { name: "Start without it" }))
  await screen.findByRole("dialog", { name: "What closes" })
  await user.keyboard("{Escape}")
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  expect(screen.getByRole("button", { name: /Start a block/ })).toBeInTheDocument()
  expect(screen.queryByRole("dialog", { name: "Block" })).not.toBeInTheDocument()
})

it("opens the tour again from the Guide", async () => {
  const { user } = setup({}, {}, memoryStorage(), "#guide")
  await user.click(await screen.findByRole("button", { name: "Take the tour" }))
  expect(await screen.findByRole("dialog", { name: "What closes" })).toBeInTheDocument()
  // Today is behind the dimmed page: what it lights is on Today.
  expect(screen.getByRole("heading", { level: 1, name: "Today", hidden: true })).toBeInTheDocument()
})

it("starts a block on the first open line as it opens, when that is switched on", async () => {
  setup({}, { auto: true, lines: [line("Write the offer")] })
  expect(await screen.findByRole("dialog", { name: "Block" })).toBeInTheDocument()
  expect(await screen.findByRole("heading", { level: 1, name: "Write the offer" })).toBeInTheDocument()
})

it("starts nothing as it opens on a computer that had the app before the switch existed", async () => {
  setup({}, { lines: [line("Write the offer")] })
  await screen.findByText("Nothing is closed now", { exact: false })
  expect(screen.queryByRole("dialog", { name: "Block" })).not.toBeInTheDocument()
})

it("starts once per opening: a reload of the same window starts nothing", async () => {
  const session = memoryStorage()
  const first = setup({}, { auto: true }, session)
  await screen.findByRole("dialog", { name: "Block" })
  first.unmount()
  setup({}, { auto: true }, session)
  await screen.findByText("Nothing is closed now", { exact: false })
  expect(screen.queryByRole("dialog", { name: "Block" })).not.toBeInTheDocument()
})

it("keeps a block that already runs as it is", async () => {
  const running = { goal: "Call the bank", started: start - 60_000, t0: start - 60_000, len: 60, asked: false, steps: 1, breaks: 0, view: "work" as const, writeAt: null, breakEnd: null, endAt: null }
  const { storage } = setup({}, { auto: true, block: running })
  expect(await screen.findByRole("heading", { level: 1, name: "Call the bank" })).toBeInTheDocument()
  expect(saved(storage).block?.started ?? running.started).toBe(running.started)
})

it("waits for a firm's notice to be read before it starts the block", async () => {
  const { user } = setup({ team: FIRM }, { auto: true })
  const notice = await screen.findByRole("dialog", { name: "A notice from Näide OÜ" })
  expect(screen.queryByRole("dialog", { name: "Block" })).not.toBeInTheDocument()
  await user.click(within(notice).getByRole("button", { name: "Olen teate läbi lugenud" }))
  expect(await screen.findByRole("dialog", { name: "Block" })).toBeInTheDocument()
})

it("switches the start on opening off and on in Settings", async () => {
  const { storage, user } = setup({}, { auto: false }, memoryStorage(), "#settings")
  const box = await screen.findByRole("checkbox", { name: "Start a block when CyberFocus opens" })
  expect(box).not.toBeChecked()
  await user.click(box)
  expect(saved(storage).auto).toBe(true)
  expect(box).toBeChecked()
})
