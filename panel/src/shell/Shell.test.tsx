import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import { fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"

const start = new Date(2026, 11, 8, 10).getTime()

it("is called CYBERFOCUS, in the rail and on the tab", async () => {
  render(<App storage={memoryStorage()} clock={() => start} />)
  expect(screen.getByText("CYBERFOCUS")).toBeInTheDocument()
  await waitFor(() => expect(document.title).toBe("Today · CYBERFOCUS"))
})

it("carries Nordspike's N as its mark, drawn as nordspike.com draws it at small sizes", () => {
  render(<App storage={memoryStorage()} clock={() => start} />)
  const mark = screen.getByText("CYBERFOCUS").closest("p")!.querySelector('svg[data-slot="mark"]')
  expect(mark).toHaveAttribute("aria-hidden", "true")
  expect(mark).toHaveAttribute("viewBox", "-1.57 -12.5 65 65")
  // The path of the site's NordMark, letter for letter.
  expect(mark?.querySelector("path")).toHaveAttribute(
    "d",
    "M0 0L4 0L4 40L0 40ZM57.86 -4.94L61.86 -4.94L61.86 40L57.86 40ZM0 0L6.81 0L61.86 40L55.06 40ZM0 -4.94L6.81 0L0 0ZM61.86 44.94L55.06 40L61.86 40ZM0 40L6.81 40L0 44.94ZM16.09 28.31L22.90 28.31L6.81 40L0 40ZM61.86 -4.94L61.86 -4.94L61.86 0.01L45.77 11.69L38.96 11.69ZM61.86 -0.94L37.56 -0.94L33.56 -4.94L61.86 -4.94Z"
  )
})

it("lists Escape among the keys, named as this keyboard prints it", async () => {
  const user = userEvent.setup()
  const keyboard = (platform: string) => Object.defineProperty(window.navigator, "platform", { value: platform, configurable: true })
  try {
    keyboard("Win32")
    const windows = render(<App storage={memoryStorage()} clock={() => start} />)
    await user.keyboard("?")
    const row = (await screen.findByText("In a block: back to the step")).closest("div")!
    expect(within(row).getByText("Esc")).toBeInTheDocument()
    expect(within(screen.getByText("In a break: full screen, or back out of it").closest("div")!).getByText("F")).toBeInTheDocument()
    windows.unmount()

    keyboard("MacIntel")
    render(<App storage={memoryStorage()} clock={() => start} />)
    await user.keyboard("?")
    expect(within((await screen.findByText("In a block: back to the step")).closest("div")!).getByText("esc")).toBeInTheDocument()
  } finally {
    Reflect.deleteProperty(window.navigator, "platform")
  }
})

it("says what happened to the lines of the old copy", () => {
  const said = (carried: "taken" | "kept" | "unread" | "moved") => {
    const view = render(<App storage={memoryStorage()} clock={() => start} carried={carried} />)
    const text = screen.getByRole("status").textContent
    view.unmount()
    return text
  }
  expect(said("taken")).toContain("The lines and blocks from the old copy are here.")
  expect(said("kept")).toContain("The app already holds lines or blocks, so nothing was taken from the old copy.")
  expect(said("unread")).toContain("The old copy's lines could not be read, so nothing was taken.")
  expect(said("moved")).toContain("The lines and blocks CYBERFOCUS kept on this computer are here.")
})

it("lists the key for a new line and the keys for the end words", async () => {
  const user = userEvent.setup()
  render(<App storage={memoryStorage()} clock={() => start} />)
  await user.keyboard("?")
  expect(within((await screen.findByText("Write a line, or in the open note")).closest("div")!).getByText("L")).toBeInTheDocument()
  const end = screen.getByText("At the end: clear and quiet, wired").closest("div")!
  expect(within(end).getByText("1")).toBeInTheDocument()
  expect(within(end).getByText("2")).toBeInTheDocument()
})

it("has eight places in the rail, and marks the one in view", async () => {
  const user = userEvent.setup()
  render(<App storage={memoryStorage()} clock={() => start} />)
  const nav = screen.getByRole("navigation", { name: "Screens" })
  expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Today1", "Week2", "Blocking3", "Music4", "Notes5", "Tasks6", "Settings7", "Guide8"])
  expect(within(nav).getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page")
  await user.click(within(nav).getByRole("link", { name: "Week" }))
  const title = await screen.findByRole("heading", { level: 1, name: "Week" })
  expect(title).toHaveFocus()
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1)
  expect(within(nav).getByRole("link", { name: "Week" })).toHaveAttribute("aria-current", "page")
  expect(within(nav).getByRole("link", { name: "Today" })).not.toHaveAttribute("aria-current")
  await waitFor(() => expect(document.title).toBe("Week · CYBERFOCUS"))
})

it("goes to each place by its number, and never from inside a field", async () => {
  const user = userEvent.setup()
  render(<App storage={memoryStorage()} clock={() => start} />)
  for (const [key, name] of [["3", "Blocking"], ["4", "Music"], ["5", "Notes"], ["6", "Tasks"], ["7", "Settings"], ["2", "Week"], ["1", "Today"]]) {
    await user.keyboard(key)
    expect(await screen.findByRole("heading", { level: 1, name })).toHaveFocus()
  }
  await user.type(screen.getByRole("textbox", { name: "A line for today" }), "2")
  expect(screen.getByRole("heading", { level: 1, name: "Today" })).toBeInTheDocument()
})

it("opens the place the address names", async () => {
  window.location.hash = "#blocking"
  render(<App storage={memoryStorage()} clock={() => start} />)
  expect(screen.getByRole("heading", { level: 1, name: "Blocking" })).toBeInTheDocument()
  // On arrival the focus stays where the browser put it: only a move takes it to the title.
  expect(screen.getByRole("heading", { level: 1, name: "Blocking" })).not.toHaveFocus()
})

it("starts a block from any place", async () => {
  const user = userEvent.setup()
  render(<App storage={memoryStorage()} clock={() => start} />)
  await user.keyboard("2")
  await user.keyboard("b")
  expect(await screen.findByRole("dialog", { name: "Start a block" })).toBeInTheDocument()
})

it("lists the numbers among the keys", async () => {
  const user = userEvent.setup()
  render(<App storage={memoryStorage()} clock={() => start} />)
  await user.keyboard("?")
  const row = (await screen.findByText("Today, Week, Blocking, Music, Notes, Tasks, Settings, Guide")).closest("div")!
  expect(["1", "2", "3", "4", "5", "6", "7", "8"].every((k) => within(row).getByText(k))).toBe(true)
})

it("shows in the rail that the record is on, and when it is paused", async () => {
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false } })
  const view = render(<App storage={memoryStorage()} clock={() => start} ask={program.ask} />)
  expect(await screen.findByText("Recording")).toBeInTheDocument()
  view.unmount()
  const paused = fakeProgram({ now: start, record: { on: true, paused: start + 15 * 60_000, fail: false } })
  render(<App storage={memoryStorage()} clock={() => start} ask={paused.ask} />)
  expect(await screen.findByText("Record paused")).toBeInTheDocument()
  expect(screen.queryByText("Recording")).not.toBeInTheDocument()
})

it("does not say Recording in the rail while the record's lines cannot be written", async () => {
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: true } })
  render(<App storage={memoryStorage()} clock={() => start} ask={program.ask} />)
  expect(await screen.findByText("Record not written")).toBeInTheDocument()
  expect(screen.queryByText("Recording")).not.toBeInTheDocument()
})

it("shows no record mark while the record is off", async () => {
  const program = fakeProgram({ now: start })
  render(<App storage={memoryStorage()} clock={() => start} ask={program.ask} />)
  await screen.findByText("Nothing is closed now")
  expect(screen.queryByText("Recording")).not.toBeInTheDocument()
})

it("narrows the rail to its icons and widens it again, and keeps the places' names for a reader", async () => {
  const user = userEvent.setup()
  render(<App storage={memoryStorage()} clock={() => start} />)
  const nav = screen.getByRole("navigation", { name: "Screens" })
  expect(nav.parentElement).not.toHaveAttribute("data-slim")
  await user.click(screen.getByRole("button", { name: "Narrow the rail" }))
  expect(nav.parentElement).toHaveAttribute("data-slim", "true")
  expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Today", "Week", "Blocking", "Music", "Notes", "Tasks", "Settings", "Guide"])
  expect(within(nav).getByRole("link", { name: "Week" })).toHaveAttribute("title", "Week")
  await user.click(screen.getByRole("button", { name: "Widen the rail" }))
  expect(nav.parentElement).not.toHaveAttribute("data-slim")
  expect(screen.getByRole("button", { name: "Narrow the rail" })).toBeInTheDocument()
})

it("remembers a narrowed rail on this computer", async () => {
  const user = userEvent.setup()
  const storage = memoryStorage()
  const view = render(<App storage={storage} clock={() => start} />)
  await user.click(screen.getByRole("button", { name: "Narrow the rail" }))
  view.unmount()
  render(<App storage={storage} clock={() => start} />)
  expect(screen.getByRole("navigation", { name: "Screens" }).parentElement).toHaveAttribute("data-slim", "true")
  expect(screen.getByRole("button", { name: "Widen the rail" })).toBeInTheDocument()
})

it("narrows the rail all the same when nothing can be kept", async () => {
  const user = userEvent.setup()
  const storage = memoryStorage()
  storage.failWrites = true
  render(<App storage={storage} clock={() => start} />)
  await user.click(screen.getByRole("button", { name: "Narrow the rail" }))
  expect(screen.getByRole("navigation", { name: "Screens" }).parentElement).toHaveAttribute("data-slim", "true")
})

it("narrows and widens the rail by S, and lists that key", async () => {
  const user = userEvent.setup()
  render(<App storage={memoryStorage()} clock={() => start} />)
  await user.keyboard("s")
  expect(screen.getByRole("navigation", { name: "Screens" }).parentElement).toHaveAttribute("data-slim", "true")
  await user.keyboard("s")
  expect(screen.getByRole("navigation", { name: "Screens" }).parentElement).not.toHaveAttribute("data-slim")
  await user.keyboard("?")
  expect(within((await screen.findByText("Narrow or widen the rail")).closest("div")!).getByText("S")).toBeInTheDocument()
})

it("still says that the record is on in a narrowed rail", async () => {
  const user = userEvent.setup()
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false } })
  render(<App storage={memoryStorage()} clock={() => start} ask={program.ask} />)
  await user.click(screen.getByRole("button", { name: "Narrow the rail" }))
  const said = await screen.findByText("Recording")
  expect(said.closest("p")).toHaveAttribute("title", "Recording")
})
