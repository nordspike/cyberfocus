import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import type { Day, Status } from "@/api/program"
import { KEY } from "@/state/persist"
import { fresh } from "@/state/reduce"
import type { BlockRecord, Line } from "@/state/types"
import { emptyDay, fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"
import type { Team } from "@/team/Notice"

// Tuesday 8 December 2026, 10:00.
const start = new Date(2026, 11, 8, 10).getTime()
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime() / 1000

const FIRM: Team = {
  name: "Näide OÜ",
  contact: "info@naide.ee",
  notice: 2,
  en: "Näide OÜ uses Deep Focus on this computer.\n\nQuestions: info@naide.ee.",
  et: "Näide OÜ kasutab selles arvutis rakendust Deep Focus.\n\nTeie õigused: küsimused info@naide.ee.",
  acked: false,
  tasks: false,
}

function setup(over: Partial<Status> = {}, hash = "", state?: object, days: Day[] = []) {
  const program = fakeProgram({ now: start, ...over }, days)
  window.location.hash = hash
  const storage = memoryStorage(state ? { [KEY]: JSON.stringify(state) } : {})
  const saved: [string, string][] = []
  const view = render(<App storage={storage} clock={() => start} ask={program.ask} saveFile={(name, text) => saved.push([name, text])} />)
  return { program, saved, user: userEvent.setup(), ...view }
}

it("shows the firm's notice, in formal Estonian first, before the first run and before anything is recorded", async () => {
  const { program, user } = setup({ fresh: true, team: FIRM })
  const notice = await screen.findByRole("dialog", { name: "A notice from Näide OÜ" })
  expect(notice).toHaveTextContent("Teie õigused")
  expect(screen.queryByRole("dialog", { name: "Deep Focus on this computer" })).not.toBeInTheDocument()
  await user.click(within(notice).getByRole("button", { name: "English" }))
  expect(notice).toHaveTextContent("Näide OÜ uses Deep Focus on this computer.")
  expect(notice).toHaveTextContent("Questions: info@naide.ee.")
  // No key reaches the page behind it.
  await user.keyboard("{Escape}b")
  expect(screen.getByRole("dialog", { name: "A notice from Näide OÜ" })).toBeInTheDocument()
  expect(program.sent("/api/record/state")).toEqual([])
  await user.click(within(notice).getByRole("button", { name: "I have read this" }))
  expect(program.sent("/api/team/ack")).toEqual([{ notice: 2 }])
  // Then the first run, as on any computer: the record starts only there.
  expect(await screen.findByRole("dialog", { name: "Deep Focus on this computer" })).toBeInTheDocument()
  expect(screen.queryByRole("dialog", { name: "A notice from Näide OÜ" })).not.toBeInTheDocument()
})

it("says the button in Estonian while the notice is in Estonian, and stays when the reading is not kept", async () => {
  const { program, user } = setup({ team: FIRM })
  const notice = await screen.findByRole("dialog", { name: "A notice from Näide OÜ" })
  program.refuse = "That the notice was read could not be kept. Try again."
  await user.click(within(notice).getByRole("button", { name: "Olen teate läbi lugenud" }))
  expect(await within(notice).findByRole("alert")).toHaveTextContent("That the notice was read could not be kept. Try again.")
  expect(screen.getByRole("dialog", { name: "A notice from Näide OÜ" })).toBeInTheDocument()
})

it("shows no notice on a computer for nobody's firm, or once it was read", async () => {
  const plain = setup()
  await screen.findByText("Nothing is closed now", { exact: false })
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  plain.unmount()
  setup({ team: { ...FIRM, acked: true } })
  await screen.findByText("Nothing is closed now", { exact: false })
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
})

it("leaves Tasks out of the rail and its key when the firm names no CRM", async () => {
  const { user } = setup({ team: { ...FIRM, acked: true } })
  await screen.findByText("Nothing is closed now", { exact: false })
  const nav = screen.getByRole("navigation", { name: "Screens" })
  expect(within(nav).queryByRole("link", { name: /Tasks/ })).not.toBeInTheDocument()
  // Settings keeps its number.
  expect(within(nav).getByRole("link", { name: /Settings/ })).toHaveTextContent("7")
  await user.keyboard("6")
  expect(screen.getByRole("heading", { level: 1, name: "Today" })).toBeInTheDocument()
})

it("tells an old computer once that its pictures stay on, and turns them off when asked", async () => {
  const { program, user } = setup({ shotsKept: true })
  const told = await screen.findByRole("region", { name: "Check-in pictures stay on here" })
  expect(told).toHaveTextContent("New computers start with them off.")
  await user.click(within(told).getByRole("button", { name: "Turn them off" }))
  await waitFor(() => expect(screen.queryByRole("region", { name: "Check-in pictures stay on here" })).not.toBeInTheDocument())
  expect(program.sent("/api/checkin")).toEqual([{ set: { v: 1, on: true, every: 30, show: "window", shots: false, keep: 14 } }, { told: true }])
})

it("keeps the pictures on when that is chosen, and says nothing more", async () => {
  const { program, user } = setup({ shotsKept: true })
  await user.click(await screen.findByRole("button", { name: "Keep them on" }))
  await waitFor(() => expect(screen.queryByRole("region", { name: "Check-in pictures stay on here" })).not.toBeInTheDocument())
  expect(program.sent("/api/checkin")).toEqual([{ told: true }])
})

const monday = emptyDay("2026-12-07", {
  secs: { active: 21_600, idle: 1800, recoff: 63_000 },
  apps: [
    { name: "Cursor", id: "com.todesktop.cursor", s: 14_400 },
    { name: "Brave Browser", id: "com.brave.Browser", browser: true, s: 7200 },
  ],
  sites: [{ name: "crm.naide.ee", in: "Brave", s: 7200 }],
  strip: "x".repeat(540) + "a".repeat(92) + "i".repeat(30) + "x".repeat(778),
  long: { from: at(7, 9), to: at(7, 10, 32) },
  notes: [{ at: at(7, 10, 30), from: at(7, 10), text: "calling the Tartu list, 14 done" }],
})
const block: BlockRecord = {
  day: "2026-12-07",
  started: at(7, 10) * 1000,
  min: 60,
  steps: 2,
  breaks: 1,
  end: "clear and quiet",
  goal: "Write the secret offer",
  ended: at(7, 11) * 1000,
  ritual: true,
}
const lines: Line[] = [
  { id: "l1", text: "Send the 3 proposals", done: false, since: "2026-12-08" },
  { id: "l2", text: "Update the price sheet", done: true, since: "2026-12-08" },
]

it("shows what the firm sees: the report Save a report makes, field by field, and saves that same file", async () => {
  const { program, saved, user } = setup(
    { who: "Alex Tamm", os: "windows", record: { on: true, paused: 0, fail: false }, team: { ...FIRM, acked: true } },
    "#week",
    { ...fresh(start), lines, blocks: [block] },
    [monday]
  )
  program.open = { at: start, windows: [{ app: "notepad", title: "plan.txt - Notepad" }], programs: 213, error: "" }
  await user.click(await screen.findByRole("button", { name: "What Näide OÜ sees" }))
  expect(await screen.findByRole("heading", { level: 1, name: "What Näide OÜ sees" })).toBeInTheDocument()
  await screen.findByRole("region", { name: "Days" })
  await user.click(screen.getByRole("button", { name: "Save this report" }))
  await waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0][0]).toBe("deep-focus-report-karl-tamm-2026-12-13.json")
  const file = JSON.parse(saved[0][1])

  // The same file as Save a report under Week.
  await user.click(screen.getByRole("button", { name: "Back to the week" }))
  await user.click(await screen.findByRole("button", { name: "Save a report" }))
  await waitFor(() => expect(saved).toHaveLength(2))
  expect(JSON.parse(saved[1][1])).toEqual(file)
  await user.click(screen.getByRole("button", { name: "What Näide OÜ sees" }))
  await screen.findByRole("region", { name: "Days" })

  // Every field of the file is on the screen.
  const who = screen.getByRole("region", { name: "Who and which computer" })
  expect(who).toHaveTextContent(file.who)
  expect(who).toHaveTextContent("Windows")
  expect(who).toHaveTextContent(file.build)
  expect(who).toHaveTextContent("Tue 8 Dec 10:00")
  expect(who).toHaveTextContent("16 November to 13 December")
  const days = screen.getByRole("region", { name: "Days" })
  expect(days).toHaveTextContent("28 days, 27 with nothing recorded.")
  const mon = within(days).getByRole("listitem")
  for (const text of ["Mon 7 Dec", "Active 6 h 00", "Idle 0 h 30", "Record off 17 h 30", "Cursor 4 h 00", "Brave Browser 2 h 00", "crm.naide.ee 2 h 00", "Longest unbroken stretch 1 h 32", "minute by minute"]) {
    expect(mon).toHaveTextContent(text)
  }
  const said = screen.getByRole("region", { name: "Check-in answers" })
  expect(said).toHaveTextContent("Mon 7 Dec 10:00 to 10:30: calling the Tartu list, 14 done")
  const blocks = screen.getByRole("region", { name: "Blocks" })
  expect(file.blocks).toEqual([{ day: "2026-12-07", started: block.started, min: 60, steps: 2, breaks: 1, end: "clear and quiet", ended: block.ended, ritual: true }])
  expect(blocks).toHaveTextContent("Mon 7 Dec, 10:00 to 11:00 · 1 h 00 · 2 steps, 1 break · clear and quiet · with the ritual")
  const shown = screen.getByRole("region", { name: "Lines" })
  expect(shown).toHaveTextContent("Open: Send the 3 proposals")
  expect(shown).toHaveTextContent("Done: Update the price sheet")
  const open = screen.getByRole("region", { name: "Windows open when it is made" })
  expect(open).toHaveTextContent("notepad: plan.txt - Notepad")
  expect(open).toHaveTextContent("213 programs running")
  // The words of a block are in neither.
  expect(document.body).not.toHaveTextContent("Write the secret offer")
  expect(saved[0][1]).not.toContain("Write the secret offer")
  // And the file itself, whole.
  expect(JSON.parse(screen.getByLabelText("The file itself").textContent ?? "")).toEqual(file)
})

it("names the employer plainly on a person's own computer, and says when the record cannot be read", async () => {
  const { program, user } = setup({ record: { on: true, paused: 0, fail: false } }, "#week")
  await user.click(await screen.findByRole("button", { name: "What your employer sees" }))
  expect(await screen.findByRole("heading", { level: 1, name: "What your employer sees" })).toBeInTheDocument()
  await screen.findByRole("region", { name: "Days" })
  program.unread = "refused"
  await user.click(screen.getByRole("button", { name: "Back to the week" }))
  await user.click(await screen.findByRole("button", { name: "What your employer sees" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("The report could not be made: the record could not be read.")
})
