import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import type { Status } from "@/api/program"
import { CheckinWindow } from "@/checkin/Checkin"
import { emptyDay, fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"
import { readReport } from "@/week/report"

// Tuesday 8 December 2026, 10:00.
const start = new Date(2026, 11, 8, 10).getTime()
const ASKED = { due: start, since: start - 30 * 60_000, shot: true }

function setup(hash: string, over: Partial<Status> = {}) {
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false }, ...over })
  const saved: [string, string][] = []
  window.location.hash = hash
  const view = render(
    <App storage={memoryStorage()} clock={() => start} ask={program.ask} saveFile={(name, text) => saved.push([name, text])} />
  )
  return { program, saved, user: userEvent.setup(), ...view }
}

it("asks in the panel what he was doing, and sends the answer to the record", async () => {
  const { program, user } = setup("", { checkin: ASKED })
  const asked = await screen.findByRole("form", { name: "What were you doing since 09:30?" })
  expect(asked).toHaveTextContent("A picture of the screen was kept on this computer. Only you can see it.")
  expect(within(asked).getByRole("button", { name: "Save" })).toBeDisabled()
  await user.type(within(asked).getByLabelText("What you were doing"), "Wrote the roofer's offer")
  await user.click(within(asked).getByRole("button", { name: "Save" }))
  await waitFor(() => expect(screen.queryByRole("form", { name: /What were you doing/ })).not.toBeInTheDocument())
  expect(program.sent("/api/checkin")).toEqual([{ text: "Wrote the roofer's offer" }])
})

it("lets a question be skipped, and says so when the answer could not be written", async () => {
  const { program, user } = setup("", { checkin: { ...ASKED, shot: false } })
  const asked = await screen.findByRole("form", { name: "What were you doing since 09:30?" })
  expect(asked).not.toHaveTextContent("A picture")
  program.refuse = "The answer could not be written to the record."
  await user.type(within(asked).getByLabelText("What you were doing"), "Calls")
  await user.click(within(asked).getByRole("button", { name: "Save" }))
  expect(await within(asked).findByRole("alert")).toHaveTextContent("The answer could not be written to the record.")
  expect(within(asked).getByLabelText("What you were doing")).toHaveValue("Calls")
  program.refuse = null
  await user.click(within(asked).getByRole("button", { name: "Skip" }))
  await waitFor(() => expect(screen.queryByRole("form", { name: /What were you doing/ })).not.toBeInTheDocument())
  expect(program.sent("/api/checkin").at(-1)).toEqual({ skip: true })
})

it("is a small window of its own that asks, and says when it can be closed", async () => {
  const program = fakeProgram({ now: start, os: "windows", checkin: ASKED })
  const user = userEvent.setup()
  let closed = 0
  render(<CheckinWindow ask={program.ask} close={() => closed++} />)
  const asked = await screen.findByRole("form", { name: "What were you doing since 09:30?" })
  expect(asked).toHaveTextContent("To speak it, press the Windows key and H.")
  await user.type(within(asked).getByLabelText("What you were doing"), "Invoices{Enter}")
  expect(await screen.findByText("Saved. This window can be closed.")).toBeInTheDocument()
  expect(program.sent("/api/checkin")).toEqual([{ text: "Invoices" }])
  expect(closed).toBe(1)
})

it("says in its window that nothing is asked, when nothing is", async () => {
  render(<CheckinWindow ask={fakeProgram({ now: start }).ask} close={() => {}} />)
  expect(await screen.findByText("Nothing is asked just now. This window can be closed.")).toBeInTheDocument()
})

it("has its switches in Settings: how often, how it asks, and the pictures", async () => {
  const { program, user } = setup("#settings", { os: "windows" })
  program.shots = { "2026-12-08": ["09-30", "10-00"] }
  const part = (await screen.findByRole("heading", { name: "Check-in" })).closest("section")!
  expect(await within(part).findByLabelText("Ask what I was doing")).toBeChecked()
  expect(within(part).getByLabelText("How often")).toHaveValue("30")
  expect(within(part).getByLabelText("How it asks")).toHaveValue("window")
  expect(part).toHaveTextContent("The answers are part of the record: Week shows them, and they are in the report file.")
  expect(part).toHaveTextContent("The pictures stay on this computer. They are in no report and are sent nowhere.")
  await user.selectOptions(within(part).getByLabelText("How often"), "15")
  await user.selectOptions(within(part).getByLabelText("How it asks"), "sound")
  await user.click(within(part).getByLabelText("Keep a picture of the screen with each question"))
  await waitFor(() => expect(program.check).toEqual({ v: 1, on: true, every: 15, show: "sound", shots: false, keep: 14 }))
})

it("shows a day's pictures to the person at the computer, and throws them all away at a second word", async () => {
  const { program, user } = setup("#settings")
  program.shots = { "2026-12-08": ["09-30", "10-00"] }
  const part = (await screen.findByRole("heading", { name: "Check-in" })).closest("section")!
  expect(await within(part).findByText(/2 pictures on this computer, 400 KB\./)).toBeInTheDocument()
  await user.click(within(part).getByRole("button", { name: "See the pictures" }))
  await user.click(await within(part).findByRole("button", { name: "10:00" }))
  expect(await within(part).findByRole("img", { name: "The screen on 2026-12-08 at 10:00" })).toHaveAttribute("src", "data:image/jpeg;base64,QUJD")
  await user.click(within(part).getByRole("button", { name: "Throw the pictures away" }))
  expect(program.sent("/api/checkin")).toEqual([])
  await user.click(within(part).getByRole("button", { name: "Yes, throw all of them away" }))
  await waitFor(() => expect(program.sent("/api/checkin")).toEqual([{ clear: true }]))
  expect(await within(part).findByText(/No pictures on this computer\./)).toBeInTheDocument()
})

it("shows in Week what was said, and puts it in the report file", async () => {
  const said = [{ at: start / 1000, from: start / 1000 - 1800, text: "Wrote the roofer's offer" }]
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false }, who: "Alex Tamm" }, [
    emptyDay("2026-12-08", { secs: { active: 3600 }, notes: said }),
  ])
  const saved: [string, string][] = []
  window.location.hash = "#week"
  render(<App storage={memoryStorage()} clock={() => start} ask={program.ask} saveFile={(name, text) => saved.push([name, text])} />)
  const user = userEvent.setup()
  const list = await screen.findByRole("list", { name: "What was said" })
  expect(within(list).getByRole("listitem")).toHaveTextContent("Tue 8 Dec 09:30 to 10:00Wrote the roofer's offer")
  await user.click(screen.getByRole("button", { name: "Save a report" }))
  await waitFor(() => expect(saved).toHaveLength(1))
  const report = readReport(saved[0][1])!
  expect(report.days.find((d) => d.day === "2026-12-08")!.notes).toEqual(said)
})

it("takes no report whose answers are not answers", () => {
  const day = { ...emptyDay("2026-12-08"), notes: [{ at: 1, from: 0, text: 7 }] }
  expect(readReport(JSON.stringify({ deepFocusReport: 1, made: 1, from: "2026-12-07", to: "2026-12-13", days: [day] }))).toBeNull()
})
