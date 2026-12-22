import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import type { Ask, Day, Status } from "@/api/program"
import { MIN } from "@/lib/time"
import { KEY } from "@/state/persist"
import { fresh } from "@/state/reduce"
import type { BlockRecord } from "@/state/types"
import { emptyDay, fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"

// Tuesday 8 December 2026, 10:00.
const start = new Date(2026, 11, 8, 10).getTime()
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime() / 1000

const monday = emptyDay("2026-12-07", {
  secs: { active: 21_600, idle: 1800, recoff: 63_000 },
  apps: [
    { name: "Cursor", id: "com.todesktop.cursor", s: 14_400 },
    { name: "Brave Browser", id: "com.brave.Browser", browser: true, s: 7200 },
  ],
  sites: [
    { name: "claude.ai", in: "Brave", s: 3600 },
    { name: "mail.google.com", in: "Brave", s: 1800 },
    { name: "", in: "Brave", s: 1800 },
  ],
  strip: "x".repeat(540) + "a".repeat(92) + "i".repeat(30) + "x".repeat(778),
  long: { from: at(7, 9), to: at(7, 10, 32) },
  gaps: [{ from: at(7, 13, 5), to: at(7, 13, 40) }],
})
const tuesday = emptyDay("2026-12-08", {
  len: 36_000,
  secs: { active: 5400, recoff: 30_600 },
  apps: [{ name: "Cursor", id: "com.todesktop.cursor", s: 5400 }],
  strip: "x".repeat(510) + "a".repeat(90) + ".".repeat(840),
  long: { from: at(8, 8, 30), to: at(8, 10) },
})
const lastWeek = emptyDay("2026-12-03", { secs: { active: 3600 }, apps: [{ name: "Notes", s: 3600 }] })
const block: BlockRecord = {
  day: "2026-12-07",
  started: at(7, 10) * 1000,
  min: 60,
  steps: 1,
  breaks: 0,
  end: "clear and quiet",
  goal: "Write the offer",
  ended: at(7, 11) * 1000,
}

function setup(over: Partial<Status> = {}, days: Day[] = [monday, tuesday, lastWeek]) {
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false }, ...over }, days)
  const storage = memoryStorage({ [KEY]: JSON.stringify({ ...fresh(start), blocks: [block] }) })
  window.location.hash = "#week"
  const saved: [string, string][] = []
  const view = render(
    <App storage={storage} clock={() => start} ask={program.ask} saveFile={(name, text) => saved.push([name, text])} />
  )
  return { program, saved, user: userEvent.setup(), ...view }
}

const total = (name: string) => within(screen.getByText(name).closest("div")!).getByRole("definition").textContent
const went = () =>
  within(screen.getByRole("list", { name: "Where it went" }))
    .getAllByRole("listitem")
    .map((li) => [li.firstElementChild?.textContent, li.lastElementChild?.textContent])
const dayButton = (name: RegExp) => screen.getByRole("button", { name })

it("asks the program for this week, Monday to Sunday", async () => {
  const { program } = setup()
  expect(await screen.findByText("7 to 13 December")).toBeInTheDocument()
  await waitFor(() =>
    expect(program.calls.map((c) => c.path)).toContain("/api/record/days?from=2026-12-07&to=2026-12-13")
  )
})

it("adds the week up: active, in blocks, idle", async () => {
  setup()
  await screen.findByRole("list", { name: "Where it went" })
  expect(total("Active")).toBe("7 h 30")
  expect(total("In blocks")).toBe("1 h 00")
  expect(total("Idle")).toBe("0 h 30")
})

it("gives every day a row, named in full for a screen reader", async () => {
  setup()
  await screen.findByRole("list", { name: "Where it went" })
  expect(dayButton(/^Monday 7 December: active 6 h 00, idle 0 h 30, in blocks 1 h 00$/)).toBeInTheDocument()
  expect(dayButton(/^Tuesday 8 December: active 1 h 30, idle 0 h 00, in blocks 0 h 00$/)).toBeInTheDocument()
  expect(dayButton(/^Sunday 13 December: active 0 h 00/)).toBeInTheDocument()
  expect(within(screen.getByRole("list", { name: "Days" })).getAllByRole("listitem")).toHaveLength(7)
})

it("draws a day as a strip: active, idle, and the block above", async () => {
  setup()
  await screen.findByRole("list", { name: "Where it went" })
  const strip = dayButton(/^Monday 7 December/).querySelector("svg")!
  expect(strip).toHaveAttribute("viewBox", "0 0 1440 12")
  const rects = (state: string) =>
    [...strip.querySelectorAll(`rect[data-state="${state}"]`)].map((r) => [r.getAttribute("x"), r.getAttribute("width")])
  expect(rects("a")).toEqual([["540", "92"]])
  expect(rects("i")).toEqual([["632", "30"]])
  expect(rects("block")).toEqual([["600", "60"]])
  // The key names no colour: the bars are white on the black page and black on the white one.
  expect(screen.getByText(/^The full bar is active, the grey one is idle, the line above is a block\./)).toBeInTheDocument()
})

it("says where the week went, a browser's time by its sites", async () => {
  setup()
  await screen.findByRole("list", { name: "Where it went" })
  expect(went()).toEqual([
    ["Cursor", "5 h 30"],
    ["claude.ai", "1 h 00"],
    ["mail.google.com", "0 h 30"],
    ["Site not known (Brave)", "0 h 30"],
  ])
})

it("shows one day when it is picked, and the week again when it is let go", async () => {
  const { user } = setup()
  await screen.findByRole("list", { name: "Where it went" })
  await user.click(dayButton(/^Tuesday 8 December/))
  expect(dayButton(/^Tuesday 8 December/)).toHaveAttribute("aria-pressed", "true")
  expect(went()).toEqual([["Cursor", "1 h 30"]])
  expect(screen.getByText("Tuesday 8 December")).toBeInTheDocument()
  await user.click(dayButton(/^Tuesday 8 December/))
  expect(went()).toHaveLength(4)
  expect(screen.getByText("The whole week")).toBeInTheDocument()
})

it("names the longest unbroken stretch and the time the program was not running", async () => {
  setup()
  await screen.findByRole("list", { name: "Where it went" })
  expect(screen.getByText("Longest unbroken stretch: 1 h 32, Monday 09:00 to 10:32.")).toBeInTheDocument()
  expect(screen.getByText("Deep Focus was not running: Monday 13:05 to 13:40.")).toBeInTheDocument()
})

it("goes a week back and forward again", async () => {
  const { program, user } = setup()
  await screen.findByRole("list", { name: "Where it went" })
  expect(screen.getByRole("button", { name: "Later week" })).toBeDisabled()
  await user.click(screen.getByRole("button", { name: "Earlier week" }))
  expect(await screen.findByText("30 November to 6 December")).toBeInTheDocument()
  await waitFor(() => expect(went()).toEqual([["Notes", "1 h 00"]]))
  expect(program.calls.map((c) => c.path)).toContain("/api/record/days?from=2026-11-30&to=2026-12-06")
  await user.click(screen.getByRole("button", { name: "Later week" }))
  expect(await screen.findByText("7 to 13 December")).toBeInTheDocument()
})

it("says so when a week holds nothing", async () => {
  setup({}, [])
  expect(await screen.findByText("Nothing is recorded in this week.")).toBeInTheDocument()
  expect(screen.queryByRole("list", { name: "Where it went" })).not.toBeInTheDocument()
})

it("switches the record on, with what it keeps said first", async () => {
  const { program, user } = setup({ record: { on: false, paused: 0, fail: false } }, [])
  expect(await screen.findByText(/The record is off\./)).toBeInTheDocument()
  expect(screen.getByText(/It stays in a folder on this computer/)).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Switch the record on" }))
  await waitFor(() => expect(program.sent("/api/record/state")).toEqual([{ on: true }]))
  expect(await screen.findByRole("button", { name: "Pause 15 min" })).toBeInTheDocument()
  expect(screen.getByText("Recording")).toBeInTheDocument()
})

it("pauses the record, says until when, and resumes", async () => {
  const { program, user } = setup()
  await user.click(await screen.findByRole("button", { name: "Pause 15 min" }))
  expect(await screen.findByText("Paused until 10:15.")).toBeInTheDocument()
  expect(program.sent("/api/record/state")).toEqual([{ pause: 15 }])
  await user.click(screen.getByRole("button", { name: "Resume" }))
  await waitFor(() => expect(program.sent("/api/record/state").at(-1)).toEqual({ resume: true }))
  expect(await screen.findByRole("button", { name: "Pause 1 hour" })).toBeInTheDocument()
})

it("switches the record off", async () => {
  const { program, user } = setup()
  await user.click(await screen.findByRole("button", { name: "Switch the record off" }))
  await waitFor(() => expect(program.sent("/api/record/state")).toEqual([{ on: false }]))
  expect(await screen.findByRole("button", { name: "Switch the record on" })).toBeInTheDocument()
})

it("says so when a line of the record could not be written", async () => {
  setup({ record: { on: true, paused: 0, fail: true } })
  expect(await screen.findByRole("alert")).toHaveTextContent("The last line of the record could not be written.")
})

it("says why when the program refuses to switch or pause the record", async () => {
  const { program, user } = setup()
  program.refuse = "The record's settings could not be saved. Nothing changed."
  await user.click(await screen.findByRole("button", { name: "Switch the record off" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("The record's settings could not be saved. Nothing changed.")
  expect(screen.getByRole("button", { name: "Switch the record off" })).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Pause 15 min" }))
  expect(await screen.findByText("Paused until 10:15.")).toBeInTheDocument()
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

it("says so when the week could not be read, and never shows it as an empty week", async () => {
  for (const how of ["refused", "thrown"] as const) {
    const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false } }, [monday])
    program.unread = how
    window.location.hash = "#week"
    const view = render(<App storage={memoryStorage()} clock={() => start} ask={program.ask} />)
    expect(await screen.findByRole("alert"), how).toHaveTextContent("The record could not be read.")
    expect(screen.queryByText("Nothing is recorded in this week.")).not.toBeInTheDocument()
    view.unmount()
  }
})

it("does not call a week unread while it is still on its way", async () => {
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false } }, [monday])
  let go = () => {}
  const held = new Promise<void>((r) => (go = r))
  const ask: Ask = async (path, body) => {
    if (path.startsWith("/api/record/days")) await held
    return program.ask(path, body)
  }
  window.location.hash = "#week"
  render(<App storage={memoryStorage()} clock={() => start} ask={ask} />)
  await screen.findByRole("button", { name: "Pause 15 min" })
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  go()
  expect(await screen.findByRole("list", { name: "Where it went" })).toBeInTheDocument()
})

it("has no record on a page the app does not serve", () => {
  window.location.hash = "#week"
  render(<App storage={memoryStorage()} clock={() => start} ask={null} />)
  expect(screen.getByText("This page is not served by the Deep Focus app, so there is no record here.")).toBeInTheDocument()
})

it("counts a block by the minutes it ran when it was filed before blocks had an end", async () => {
  const old = { ...block, ended: undefined, goal: undefined, started: at(8, 9) * 1000, day: "2026-12-08", min: 30 }
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false } }, [monday, tuesday])
  const storage = memoryStorage({ [KEY]: JSON.stringify({ ...fresh(start), blocks: [old] }) })
  window.location.hash = "#week"
  render(<App storage={storage} clock={() => start} ask={program.ask} />)
  await screen.findByRole("list", { name: "Where it went" })
  expect(total("In blocks")).toBe("0 h 30")
  const strip = dayButton(/^Tuesday 8 December/).querySelector("svg")!
  expect(strip.querySelector('rect[data-state="block"]')).toHaveAttribute("x", "540")
  expect(strip.querySelector('rect[data-state="block"]')).toHaveAttribute("width", "30")
  expect(MIN).toBe(60_000)
})

/** The Week screen over a day list and the blocks the panel has kept. */
function withBlocks(blocks: BlockRecord[], days: Day[] = [monday]) {
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false } }, days)
  const storage = memoryStorage({ [KEY]: JSON.stringify({ ...fresh(start), blocks }) })
  window.location.hash = "#week"
  render(<App storage={storage} clock={() => start} ask={program.ask} />)
}
const blockLines = (day: RegExp) =>
  [...dayButton(day).querySelectorAll('rect[data-state="block"]')].map((r) => [r.getAttribute("x"), r.getAttribute("width")])
/** Answers for one week are held back until `go`. */
function holding(week: string, days: Day[]) {
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false } }, days)
  let go = () => {}
  const held = new Promise<void>((r) => (go = r))
  const ask: Ask = async (path, body) => {
    if (path.startsWith(`/api/record/days?from=${week}`)) await held
    return program.ask(path, body)
  }
  window.location.hash = "#week"
  render(<App storage={memoryStorage()} clock={() => start} ask={ask} />)
  return { go: () => go(), user: userEvent.setup() }
}

it("draws a block to the minute it ended, its breaks included", async () => {
  withBlocks([{ ...block, ended: at(7, 11, 30) * 1000 }])
  await screen.findByRole("list", { name: "Where it went" })
  expect(blockLines(/^Monday 7 December/)).toEqual([["600", "90"]])
})

it("cuts a block that began the evening before at midnight", async () => {
  withBlocks([{ ...block, day: "2026-12-06", started: at(6, 23, 30) * 1000, ended: at(7, 0, 30) * 1000 }])
  await screen.findByRole("list", { name: "Where it went" })
  expect(blockLines(/^Monday 7 December/)).toEqual([["0", "30"]])
})

it("orders where it went by time, whatever order the record gives", async () => {
  const apps = [
    { name: "Small", s: 600 },
    { name: "Big", s: 7200 },
  ]
  setup({}, [emptyDay("2026-12-07", { secs: { active: 7800 }, apps })])
  await screen.findByRole("list", { name: "Where it went" })
  expect(went()).toEqual([
    ["Big", "2 h 00"],
    ["Small", "0 h 10"],
  ])
})

it("folds what is past the twelfth row into Everything else", async () => {
  const apps = Array.from({ length: 14 }, (_, i) => ({ name: `App ${i + 1}`, s: (20 - i) * 600 }))
  setup({}, [emptyDay("2026-12-07", { secs: { active: 3600 }, apps })])
  await screen.findByRole("list", { name: "Where it went" })
  const rows = went()
  expect(rows).toHaveLength(13)
  expect(rows[11]).toEqual(["App 12", "1 h 30"])
  expect(rows[12]).toEqual(["Everything else", "2 h 30"])
})

it("takes the longest unbroken stretch from whichever day holds it", async () => {
  setup({}, [monday, { ...tuesday, long: { from: at(8, 8), to: at(8, 10) } }])
  await screen.findByRole("list", { name: "Where it went" })
  expect(screen.getByText("Longest unbroken stretch: 2 h 00, Tuesday 08:00 to 10:00.")).toBeInTheDocument()
})

it("does not show the week before under the name of the one still on its way", async () => {
  const { go, user } = holding("2026-11-30", [monday, lastWeek])
  await screen.findByRole("list", { name: "Where it went" })
  await user.click(screen.getByRole("button", { name: "Earlier week" }))
  expect(await screen.findByText("30 November to 6 December")).toBeInTheDocument()
  expect(screen.queryByRole("list", { name: "Where it went" })).not.toBeInTheDocument()
  go()
  await waitFor(() => expect(went()).toEqual([["Notes", "1 h 00"]]))
})

it("keeps the week on screen when the answer for the one left behind lands late", async () => {
  const { go, user } = holding("2026-12-07", [monday, lastWeek])
  await user.click(await screen.findByRole("button", { name: "Earlier week" }))
  await waitFor(() => expect(went()).toEqual([["Notes", "1 h 00"]]))
  go()
  await new Promise((r) => setTimeout(r, 20))
  expect(went()).toEqual([["Notes", "1 h 00"]])
})

it("lists the blocks of the week, with their steps and how they ended", () => {
  setup()
  return waitFor(() => {
    const list = screen.getByRole("list", { name: "Blocks" })
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Mon 7 Dec, 10:00 · 1 h 00 · 1 step, no breaks · clear and quiet · Write the offer",
    ])
  })
})

it("saves four weeks as one report file, with the blocks, the lines and what is open", async () => {
  const { program, saved, user } = setup({ who: "Alex Tamm", os: "windows" })
  program.open = { at: start, windows: [{ app: "notepad", title: "plan.txt - Notepad" }], programs: 213, error: "" }
  await user.click(await screen.findByRole("button", { name: "Save a report" }))
  await waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0][0]).toBe("deep-focus-report-karl-tamm-2026-12-13.json")
  const file = JSON.parse(saved[0][1])
  expect(file).toMatchObject({ deepFocusReport: 1, who: "Alex Tamm", made: start, os: "windows", from: "2026-11-16", to: "2026-12-13" })
  expect(file.days).toHaveLength(28)
  expect(file.days.find((d: Day) => d.day === "2026-12-07")).toEqual(monday)
  // A block goes with its numbers and end word, never its words.
  expect(file.blocks).toEqual([{ ...block, goal: undefined }])
  expect(file.blocks[0]).not.toHaveProperty("goal")
  expect(file.lines).toEqual([])
  expect(file.open.windows).toEqual([{ app: "notepad", title: "plan.txt - Notepad" }])
})

it("puts no word written in the ritual into the report, only that the ritual was used", async () => {
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false } }, [monday, tuesday, lastWeek])
  const ritual: BlockRecord = { ...block, day: "2026-12-08", started: at(8, 9) * 1000, ended: at(8, 9, 40) * 1000, min: 40, goal: "Finish the hard letter to my landlord", ritual: true }
  const storage = memoryStorage({ [KEY]: JSON.stringify({ ...fresh(start), blocks: [block, ritual] }) })
  window.location.hash = "#week"
  const saved: [string, string][] = []
  render(<App storage={storage} clock={() => start} ask={program.ask} saveFile={(name, text) => saved.push([name, text])} />)
  await userEvent.setup().click(await screen.findByRole("button", { name: "Save a report" }))
  await waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0][1]).not.toContain("landlord")
  expect(saved[0][1]).not.toContain("Write the offer")
  const file = JSON.parse(saved[0][1])
  expect(file.blocks).toEqual([
    { day: "2026-12-07", started: block.started, min: 60, steps: 1, breaks: 0, end: "clear and quiet", ended: block.ended },
    { day: "2026-12-08", started: at(8, 9) * 1000, min: 40, steps: 1, breaks: 0, end: "clear and quiet", ended: at(8, 9, 40) * 1000, ritual: true },
  ])
})

it("says so when the weeks for a report cannot be read", async () => {
  const { program, saved, user } = setup()
  await screen.findByRole("button", { name: "Save a report" })
  program.unread = "refused"
  await user.click(screen.getByRole("button", { name: "Save a report" }))
  expect(await screen.findByText("The report was not made: the record could not be read.")).toBeInTheDocument()
  expect(saved).toHaveLength(0)
})

const theirs = {
  deepFocusReport: 1,
  who: "Alex Tamm",
  made: new Date(2026, 11, 11, 16, 2).getTime(),
  os: "windows",
  build: "0a1b2c3d4e5f",
  from: "2026-11-16",
  to: "2026-12-13",
  days: [emptyDay("2026-12-09", { secs: { active: 7200, idle: 600 }, apps: [{ name: "EXCEL", id: "excel.exe", s: 7200 }], strip: "x".repeat(600) + "a".repeat(120) + "x".repeat(720) })],
  blocks: [{ ...block, day: "2026-12-09", started: at(9, 10) * 1000, ended: at(9, 10, 50) * 1000, min: 50, goal: "Price list for Rakvere" }],
  lines: [
    { id: "l1", text: "Price list for Rakvere", done: true, since: "2026-12-09" },
    { id: "l2", text: "Call the supplier", done: false, since: "2026-12-11" },
  ],
  open: { at: new Date(2026, 11, 11, 16, 2).getTime(), windows: [{ app: "EXCEL", title: "prices.xlsx - Excel" }], programs: 180, error: "" },
}
const asFile = (content: unknown, name = "report.json") => new File([typeof content === "string" ? content : JSON.stringify(content)], name, { type: "application/json" })

it("opens a report and shows that person's week in place of this computer's", async () => {
  const { user } = setup()
  await user.upload(await screen.findByLabelText("Open a report"), asFile(theirs))
  const banner = await screen.findByRole("region", { name: "Report" })
  expect(banner).toHaveTextContent("Alex Tamm, Windows. Made Fri 11 Dec 16:02.")
  expect(total("Active")).toBe("2 h 00")
  expect(total("In blocks")).toBe("0 h 50")
  expect(screen.getAllByText("EXCEL").length).toBeGreaterThan(0)
  expect(screen.queryByText("Cursor")).not.toBeInTheDocument()
  // It is read, not run: nothing here switches or pauses a record.
  expect(screen.queryByRole("button", { name: /Pause|Switch the record/ })).not.toBeInTheDocument()
  expect(within(screen.getByRole("list", { name: "Blocks" })).getByRole("listitem")).toHaveTextContent("Price list for Rakvere")
  expect(within(screen.getByRole("list", { name: "Lines" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    "Done: Price list for Rakvere",
    "Open: Call the supplier",
  ])
  expect(screen.getByRole("list", { name: "Open when it was made" })).toHaveTextContent("EXCELprices.xlsx - Excel")
  expect(banner).toHaveTextContent("1 window, 180 programs")
  await user.click(screen.getByRole("button", { name: "Back to this computer" }))
  expect(await screen.findByText("Cursor")).toBeInTheDocument()
  expect(screen.queryByRole("region", { name: "Report" })).not.toBeInTheDocument()
})

it("turns to the weeks a report holds, and no further", async () => {
  const { user } = setup()
  await user.upload(await screen.findByLabelText("Open a report"), asFile(theirs))
  await screen.findByRole("region", { name: "Report" })
  expect(screen.getByText("7 to 13 December")).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Later week" })).toBeDisabled()
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole("button", { name: "Earlier week" }))
  expect(screen.getByText("16 to 22 November")).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Earlier week" })).toBeDisabled()
})

it("refuses a file that is not a report, and one whose days are not days", async () => {
  const { user } = setup()
  const open = await screen.findByLabelText("Open a report")
  await user.upload(open, asFile("hello"))
  expect(await screen.findByText("That file is not a Deep Focus report.")).toBeInTheDocument()
  await user.upload(open, asFile({ ...theirs, days: [{ day: "2026-12-09" }] }))
  expect(await screen.findAllByText("That file is not a Deep Focus report.")).not.toHaveLength(0)
  expect(screen.queryByRole("region", { name: "Report" })).not.toBeInTheDocument()
  expect(screen.getByText("Cursor")).toBeInTheDocument()
})

it("takes a report dropped on the page", async () => {
  setup()
  await screen.findByRole("button", { name: "Save a report" })
  fireEvent.drop(screen.getByRole("heading", { level: 1, name: "Week" }), { dataTransfer: { files: [asFile(theirs)] } })
  expect(await screen.findByRole("region", { name: "Report" })).toHaveTextContent("Alex Tamm")
})
