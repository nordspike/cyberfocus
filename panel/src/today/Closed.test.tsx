import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

import { App } from "@/App"
import { MIN } from "@/lib/time"
import { memoryStorage } from "@/test/storage"
import { fakeProgram } from "@/test/program"

const start = new Date(2026, 11, 8, 10).getTime()
const HOME = "http://127.0.0.1:47800"

function setup(program: ReturnType<typeof fakeProgram> | null, extension: string | null = "0.1.0", origin: string | null = HOME, own = false) {
  const time = { now: start }
  if (program) program.status.now = start
  const view = render(
    <App storage={memoryStorage()} clock={() => time.now} origin={origin} ask={program ? program.ask : null} extension={extension} own={own} />
  )
  return { time, user: userEvent.setup(), ...view }
}

it("says nothing closes from a page the app does not serve", () => {
  setup(null)
  expect(screen.getByText("Nothing closes from this page")).toBeInTheDocument()
  expect(screen.queryByRole("link", { name: "Open the app with these lines and blocks" })).not.toBeInTheDocument()
})

it("offers the way to the app from a copy opened from disk", () => {
  setup(null, null, null)
  expect(screen.getByText("Nothing closes from this page")).toBeInTheDocument()
  expect(screen.getByRole("link", { name: "Open the app with these lines and blocks" })).toHaveAttribute(
    "href",
    expect.stringContaining("http://127.0.0.1:47800/#take=")
  )
})

it("says what a block will close, by the program's own list", async () => {
  const program = fakeProgram()
  setup(program)
  expect(await screen.findByText("Nothing is closed now")).toBeInTheDocument()
  expect(screen.getByText("3 sites close when a block starts.")).toBeInTheDocument()
  expect(program.calls[0]).toEqual({ path: "/api/now", body: undefined })
})

it("counts apps too, and names the daily hours", async () => {
  setup(fakeProgram({ rule: { v: 1, sites: ["youtube.com"], apps: ["Steam"], from: "22:00", to: "08:50" } }))
  expect(await screen.findByText("1 site and 1 app close when a block starts, and every day from 22:00 to 08:50.")).toBeInTheDocument()
})

it("says closes for a list of one", async () => {
  setup(fakeProgram({ rule: { v: 1, sites: ["youtube.com"], apps: [], from: "", to: "" } }))
  expect(await screen.findByText("1 site closes when a block starts.")).toBeInTheDocument()
})

it("says so when the list is empty", async () => {
  setup(fakeProgram({ rule: { v: 1, sites: [], apps: [], from: "", to: "" } }))
  expect(await screen.findByText("The list is empty, so a block closes nothing.")).toBeInTheDocument()
})

it("says until when it is closed, and by what", async () => {
  setup(fakeProgram({ closed: true, until: start + 50 * MIN, why: "block" }))
  expect(await screen.findByText("Closed until 10:50")).toBeInTheDocument()
  expect(screen.getByText("3 sites, for the block.")).toBeInTheDocument()
})

it("names the daily hours as the reason", async () => {
  setup(fakeProgram({ closed: true, until: start + 50 * MIN, why: "hours" }))
  expect(await screen.findByText("3 sites, by the daily hours.")).toBeInTheDocument()
})

it("stops saying Closed once the hour the program gave has passed", async () => {
  const { time } = setup(fakeProgram({ closed: true, until: start + 50 * MIN, why: "block" }))
  await screen.findByText("Closed until 10:50")
  time.now += 51 * MIN
  // The clock is looked at again; the stand-in still gives its old answer.
  document.dispatchEvent(new Event("visibilitychange"))
  expect(await screen.findByText("Nothing is closed now")).toBeInTheDocument()
})

it("asks the program again the moment the closing ends, so the line does not wait for the half minute", async () => {
  // The hour is by the real clock here: the program's own timer runs on it.
  const program = fakeProgram({ closed: true, until: Date.now() + 100, why: "hours" })
  setup(program)
  await screen.findByText(/^Closed until/)
  program.status = { ...program.status, closed: false, until: 0, why: "" }
  expect(await screen.findByText("Nothing is closed now", {}, { timeout: 5000 })).toBeInTheDocument()
})

it("asks the program every half minute while the page is in view", async () => {
  vi.useFakeTimers()
  try {
    const program = fakeProgram()
    setup(program)
    const asks = () => program.calls.filter((call) => call.path === "/api/now").length
    await act(async () => void (await vi.advanceTimersByTimeAsync(29_000)))
    expect(asks()).toBe(1)
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)))
    expect(asks()).toBe(2)
  } finally {
    vi.useRealTimers()
  }
})

it("does not ask the program while the page is out of view", async () => {
  const program = fakeProgram()
  setup(program)
  await screen.findByText("Nothing is closed now")
  const asked = program.calls.length
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true })
  try {
    document.dispatchEvent(new Event("visibilitychange"))
    await new Promise((r) => setTimeout(r, 20))
    expect(program.calls.length).toBe(asked)
  } finally {
    // Back to the page's own answer.
    Reflect.deleteProperty(document, "visibilityState")
  }
  document.dispatchEvent(new Event("visibilitychange"))
  await waitFor(() => expect(program.calls.length).toBe(asked + 1))
})

it("says the program does not answer when what is on its port refuses the question", async () => {
  setup({ ...fakeProgram(), ask: async () => ({ ok: false, status: 403, data: null }) })
  expect(await screen.findByText("Deep Focus does not answer")).toBeInTheDocument()
})

it("says the program does not answer", async () => {
  const program = fakeProgram()
  program.down = true
  setup(program)
  expect(await screen.findByText("Deep Focus does not answer")).toBeInTheDocument()
  expect(screen.getByText("Nothing is closed by it now. Open the Deep Focus app again, then reload this page.")).toBeInTheDocument()
})

it("says this browser has no extension, with the way to set it up", async () => {
  const { user } = setup(fakeProgram(), null)
  const line = (await screen.findByText(/This browser has no Deep Focus extension, so sites stay open in it\./)).closest("p")!
  await user.click(within(line).getByRole("link", { name: "Set it up" }))
  expect(await screen.findByRole("heading", { level: 1, name: "Blocking" })).toBeInTheDocument()
})

it("does not warn of a missing extension when the listed sites are closed in every browser anyway", async () => {
  const { unmount } = setup(fakeProgram({ gate: "proven" }), null, HOME, true)
  await screen.findByText("Nothing is closed now")
  expect(screen.queryByText(/so sites stay open/)).not.toBeInTheDocument()
  unmount()
})

it("does not ask Deep Focus' own window for an extension: it says when no browser reports", async () => {
  const { user, unmount } = setup(fakeProgram(), null, HOME, true)
  await screen.findByText("Nothing is closed now")
  expect(screen.queryByText(/This browser has no Deep Focus extension/)).not.toBeInTheDocument()
  const line = screen.getByText(/No browser has reported to Deep Focus, so sites stay open\./).closest("p")!
  await user.click(within(line).getByRole("link", { name: "Set it up" }))
  expect(await screen.findByRole("heading", { level: 1, name: "Blocking" })).toBeInTheDocument()
  unmount()
  window.location.hash = ""
  setup(fakeProgram({ heard: { Chrome: start - 20 * MIN } }), null, HOME, true)
  await screen.findByText("Nothing is closed now")
  expect(screen.queryByText(/so sites stay open/)).not.toBeInTheDocument()
})

it("sends every change to the program, which keeps a copy for a window that holds nothing", async () => {
  const program = fakeProgram()
  const { user } = setup(program)
  await screen.findByText("Nothing is closed now")
  expect(program.sent("/api/state")).toEqual([])
  await user.type(screen.getByRole("textbox", { name: "A line for today" }), "Write the offer{Enter}")
  await waitFor(() => expect(program.sent("/api/state")).toHaveLength(1))
  expect((program.kept as { lines: { text: string }[] }).lines.map((l) => l.text)).toEqual(["Write the offer"])
  // Sent so that it still arrives when the window goes right after.
  expect(program.calls.find((c) => c.path === "/api/state")?.leaving).toBe(true)
})

it("tells the program a block's end and its step, and the new step when it is written again", async () => {
  const program = fakeProgram()
  const { user } = setup(program)
  await screen.findByText("Nothing is closed now")
  await user.keyboard("b")
  await user.type(within(screen.getByRole("dialog", { name: "Start a block" })).getByRole("textbox"), "Write the offer{Enter}{Enter}{Enter}")
  await waitFor(() => expect(program.sent("/api/focus")).toEqual([{ until: start + 60 * MIN, goal: "Write the offer" }]))
  await user.keyboard("r")
  await user.type(await screen.findByRole("textbox"), "Write the first price line")
  await user.click(screen.getByRole("button", { name: "Back to it" }))
  await waitFor(() => expect(program.sent("/api/focus").at(-1)).toEqual({ until: start + 60 * MIN, goal: "Write the first price line" }))
})

it("asks the extension for a look the moment the program has the block", async () => {
  const program = fakeProgram()
  const { user } = setup(program)
  const asked: unknown[] = []
  const hear = (e: MessageEvent) => asked.push(e.data)
  window.addEventListener("message", hear)
  try {
    await user.keyboard("b")
    await user.type(within(screen.getByRole("dialog", { name: "Start a block" })).getByRole("textbox"), "Write the offer{Enter}{Enter}{Enter}")
    await waitFor(() => expect(asked).toContain("deep-focus:look"))
  } finally {
    window.removeEventListener("message", hear)
  }
})

it("stays closed until the block's time is up when the block is ended early", async () => {
  const program = fakeProgram()
  const { user, time } = setup(program)
  await user.keyboard("b")
  await user.type(within(screen.getByRole("dialog", { name: "Start a block" })).getByRole("textbox"), "Write the offer{Enter}{Enter}{Enter}")
  await screen.findByRole("dialog", { name: "Block" })
  time.now += 10 * MIN
  await user.keyboard("e")
  await user.keyboard("1")
  await waitFor(() => expect(program.sent("/api/focus").at(-1)).toEqual({ until: 0, goal: "" }))
  expect(await screen.findByText("Closed until 11:00")).toBeInTheDocument()
})

const begin = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.keyboard("b")
  await user.type(within(screen.getByRole("dialog", { name: "Start a block" })).getByRole("textbox"), "Write the offer{Enter}{Enter}{Enter}")
  return screen.findByRole("dialog", { name: "Block" })
}

it("says in the block that nothing is closed while the program does not answer, and tells it again when it does", async () => {
  const program = fakeProgram()
  const { user } = setup(program)
  await screen.findByText("Nothing is closed now")
  program.down = true
  const block = await begin(user)
  expect(await within(block).findByRole("alert")).toHaveTextContent("Nothing is closed. Deep Focus on this computer does not answer.")
  program.down = false
  document.dispatchEvent(new Event("visibilitychange"))
  await waitFor(() => expect(program.status).toMatchObject({ closed: true, until: start + 60 * MIN, goal: "Write the offer" }))
  await waitFor(() => expect(within(block).queryByRole("alert")).not.toBeInTheDocument())
})

it("says so in the block when the program stops answering in the middle of it", async () => {
  const program = fakeProgram()
  const { user } = setup(program)
  await screen.findByText("Nothing is closed now")
  const block = await begin(user)
  await waitFor(() => expect(program.status.closed).toBe(true))
  expect(within(block).queryByRole("alert")).not.toBeInTheDocument()
  program.down = true
  document.dispatchEvent(new Event("visibilitychange"))
  expect(await within(block).findByRole("alert")).toHaveTextContent("Nothing is closed. Deep Focus on this computer does not answer.")
})

it("says in the block what the program said when it refuses the block", async () => {
  const program = fakeProgram()
  const { user } = setup(program)
  await screen.findByText("Nothing is closed now")
  program.refuse = "The block could not be saved, so a restart of Deep Focus would forget it."
  const block = await begin(user)
  expect(await within(block).findByRole("alert")).toHaveTextContent(/^The block could not be saved, so a restart of Deep Focus would forget it\.$/)
})

it("says nothing of the kind in a block on a page the app does not serve", async () => {
  const { user } = setup(null, null, null)
  const block = await begin(user)
  await new Promise((r) => setTimeout(r, 20))
  expect(within(block).queryByRole("alert")).not.toBeInTheDocument()
})

it("tells the program nothing when no block was started here", async () => {
  const program = fakeProgram({ closed: true, until: start + 50 * MIN, why: "block" })
  setup(program)
  await screen.findByText("Closed until 10:50")
  expect(program.sent("/api/focus")).toEqual([])
})
