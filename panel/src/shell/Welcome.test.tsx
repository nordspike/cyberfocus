import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import type { Status } from "@/api/program"
import { fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"

const start = new Date(2026, 11, 8, 10).getTime()

function setup(over: Partial<Status> = {}) {
  const program = fakeProgram({ now: start, fresh: true, os: "windows", ...over })
  window.location.hash = ""
  const reloads: number[] = []
  const view = render(<App storage={memoryStorage()} clock={() => start} ask={program.ask} reload={() => reloads.push(1)} />)
  return { program, reloads, user: userEvent.setup(), ...view }
}

it("greets a computer nobody has set up, and says what the record keeps and what it never keeps", async () => {
  setup()
  const hello = await screen.findByRole("dialog", { name: "CyberFocus" })
  expect(hello).toHaveTextContent("Your distracting sites and apps close while a block runs.")
  expect(hello).toHaveTextContent("the app in front, the site, idle time. Never keys, never page content, never private windows.")
  expect(hello).toHaveTextContent("Week shows it and pauses it.")
})

it("starts with the record: the name is kept and the record is switched on", async () => {
  const { program, user } = setup()
  await user.type(await screen.findByLabelText("Your name (optional)"), "Alex Tamm")
  await user.click(screen.getByRole("button", { name: "Start with the record" }))
  // The tour follows the first run (FirstRun.test.tsx).
  expect(await screen.findByRole("dialog", { name: "What closes" })).toBeInTheDocument()
  expect(program.sent("/api/who")).toEqual([{ name: "Alex Tamm" }])
  expect(program.sent("/api/record/state")).toEqual([{ on: true }])
  expect(await screen.findByText("Recording")).toBeInTheDocument()
})

it("starts without the record when that is chosen", async () => {
  const { program, user } = setup()
  await user.click(await screen.findByRole("button", { name: "Start without it" }))
  expect(await screen.findByRole("dialog", { name: "What closes" })).toBeInTheDocument()
  expect(program.sent("/api/who")).toEqual([{ name: "" }])
  expect(program.sent("/api/record/state")).toEqual([])
})

it("stays, and says why, when the program does not switch the record on", async () => {
  const { program, user } = setup()
  program.refuse = "The record's settings could not be saved. Nothing changed."
  await user.click(await screen.findByRole("button", { name: "Start with the record" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("The record's settings could not be saved. Nothing changed.")
  expect(screen.getByRole("dialog")).toBeInTheDocument()
  // The first run is not over: the name is kept only once the record is on.
  expect(program.sent("/api/who")).toEqual([])
})

it("does not greet a computer that is set up, and lets no single key through while it greets", async () => {
  const known = setup({ fresh: false })
  await screen.findByText("Nothing is closed now", { exact: false })
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  known.unmount()
  const { user } = setup()
  await screen.findByRole("dialog", { name: "CyberFocus" })
  await user.keyboard("{Escape}")
  expect(screen.getByRole("dialog", { name: "CyberFocus" })).toBeInTheDocument()
  expect(screen.queryByRole("dialog", { name: "Start a block" })).not.toBeInTheDocument()
})

it("loads the new panel once a newer copy of the program answers, but never in a block", async () => {
  const { program, reloads, user } = setup({ fresh: false, build: "aaaaaaaaaaaa" })
  await screen.findByText("Nothing is closed now", { exact: false })
  program.status = { ...program.status, build: "bbbbbbbbbbbb" }
  document.dispatchEvent(new Event("visibilitychange"))
  await waitFor(() => expect(reloads).toHaveLength(1))
  // In a block the step stays on screen: the new panel waits for its end.
  await user.keyboard("b")
  await user.type(await screen.findByRole("textbox", { name: "I will" }), "Write the offer{Enter}{Enter}{Enter}")
  program.status = { ...program.status, build: "cccccccccccc" }
  document.dispatchEvent(new Event("visibilitychange"))
  await waitFor(() => expect(program.calls.filter((c) => c.path === "/api/now").length).toBeGreaterThan(3))
  expect(reloads).toHaveLength(1)
})
