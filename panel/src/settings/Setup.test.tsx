import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import type { Status } from "@/api/program"
import { fakeProgram, RULE } from "@/test/program"
import { memoryStorage } from "@/test/storage"

// Tuesday 8 December 2026, 08:00: before the working day.
const start = new Date(2026, 11, 8, 8).getTime()

function setup(over: Partial<Status> = {}, screenAt = "#settings", extension: string | null = null) {
  const program = fakeProgram({ now: start, os: "windows", gate: "written", ...over })
  program.running = [
    { name: "Discord", label: "Discord", listed: false },
    { name: "steam", label: "Steam", listed: false },
    { name: "chrome", label: "Google Chrome", listed: false },
  ]
  window.location.hash = screenAt
  const view = render(<App storage={memoryStorage()} clock={() => start} ask={program.ask} extension={extension} />)
  return { program, user: userEvent.setup(), ...view }
}

const setupSection = () => screen.findByRole("region", { name: "Make blocking work" })

it("sets the working hours with one press", async () => {
  const { program, user } = setup()
  const box = await setupSection()
  await user.click(within(box).getByRole("button", { name: "Close the list from 09:00 to 17:00 every day" }))
  await waitFor(() => expect(program.status.rule).toMatchObject({ from: "09:00", to: "17:00" }))
  expect(await within(box).findByText(/Closed every day from 09:00 to 17:00\./)).toBeInTheDocument()
})

it("shows the gate green only when a browser proved it, and the check address until then", async () => {
  const { program, user } = setup({ gate: "obeyed" })
  const box = await setupSection()
  expect(within(box).getByText(/not proven yet/)).toBeInTheDocument()
  expect(within(box).getByText("http://check.deepfocus.invalid/")).toBeInTheDocument()
  expect(within(box).queryByText(/Proven:/)).not.toBeInTheDocument()
  // The extension is the fallback, and named only while the gate is not proven.
  expect(within(box).getByRole("link", { name: "the extension" })).toHaveAttribute("href", "#blocking")
  program.status = { ...program.status, gate: "proven", gateProven: start }
  await user.click(screen.getByRole("button", { name: "Look again" }))
  expect(await within(box).findByText(/Proven: a browser on this computer obeys Deep Focus\./)).toBeInTheDocument()
  expect(within(box).queryByText("http://check.deepfocus.invalid/")).not.toBeInTheDocument()
  expect(within(box).queryByRole("link", { name: "the extension" })).not.toBeInTheDocument()
})

it("picks apps from those running, by the names people know", async () => {
  const { program, user } = setup()
  const box = await setupSection()
  const picker = await within(box).findByRole("list", { name: "Running now" })
  expect(within(picker).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["DiscordAdd", "SteamAdd", "Google ChromeAdd"])
  await user.click(within(picker).getByRole("button", { name: "Add Discord" }))
  await waitFor(() => expect(program.status.rule.apps).toEqual(["Discord"]))
  expect(await within(picker).findByText("On the list")).toBeInTheDocument()
})

it("Blocking says every browser is closed only when the gate is proven, and the extension steps only otherwise", async () => {
  setup({ gate: "written", rule: RULE }, "#blocking")
  expect(await screen.findByText(/not proven in a browser yet/)).toBeInTheDocument()
  expect(screen.getByRole("list", { name: "Set up a browser" })).toBeInTheDocument()
  expect(screen.queryByText(/Every browser on this computer/)).not.toBeInTheDocument()
})

it("Blocking leaves the extension steps out once the gate is proven", async () => {
  setup({ gate: "proven", rule: RULE }, "#blocking")
  expect(await screen.findByText(/Every browser on this computer: the listed sites are closed by Deep Focus itself/)).toBeInTheDocument()
  expect(screen.queryByRole("list", { name: "Set up a browser" })).not.toBeInTheDocument()
})

it("the check address is a link, opened by the program in his everyday browser", async () => {
  const { program, user } = setup({ gate: "written" })
  const box = await setupSection()
  const link = within(box).getByRole("link", { name: "http://check.deepfocus.invalid/" })
  expect(link).toHaveAttribute("href", "http://check.deepfocus.invalid/")
  await user.click(link)
  await waitFor(() => expect(program.sent("/api/gate/check")).toHaveLength(1))
})
