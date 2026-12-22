import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import type { Status, System } from "@/api/program"
import { fakeProgram, SYSTEM } from "@/test/program"
import { memoryStorage } from "@/test/storage"

// Tuesday 8 December 2026, 10:00.
const start = new Date(2026, 11, 8, 10).getTime()

function setup(
  over: Partial<Status> = {},
  sys: Partial<System> = {},
  extension: string | null = "1.3",
  paint: () => Promise<void> = () => Promise.resolve(),
  own = false
) {
  const program = fakeProgram({ now: start, record: { on: true, paused: 0, fail: false }, heard: { Brave: start - 12_000 }, ...over })
  program.system = { ...SYSTEM, ...sys }
  const saved: [string, string][] = []
  const painted: [number, number][] = []
  window.location.hash = "#settings"
  const view = render(
    <App
      storage={memoryStorage()}
      clock={() => start}
      ask={program.ask}
      extension={extension}
      own={own}
      saveFile={(name, text) => saved.push([name, text])}
      wallpaper={(width, height) => (painted.push([width, height]), paint())}
    />
  )
  return { program, saved, painted, user: userEvent.setup(), ...view }
}

/** The row of the overview under one name. */
const row = async (name: string) => (await screen.findByText(name, { selector: "dt" })).closest("div")!

it("is the seventh place, under the number 7, and no switch to white is left", async () => {
  window.location.hash = ""
  const user = userEvent.setup()
  render(<App storage={memoryStorage()} clock={() => start} ask={fakeProgram({ now: start }).ask} />)
  const nav = screen.getByRole("navigation", { name: "Screens" })
  expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Today1", "Week2", "Blocking3", "Music4", "Notes5", "Tasks6", "Settings7", "Guide8"])
  await user.keyboard("7")
  expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toHaveFocus()
  expect(screen.queryByRole("button", { name: /Switch to/ })).not.toBeInTheDocument()
})

it("says which copy runs, and where it and its data lie", async () => {
  setup()
  expect(await row("System")).toHaveTextContent("Windows")
  expect(await row("Version")).toHaveTextContent("0a1b2c3d4e5f, built Tue 8 Dec 09:00")
  expect(await row("Running since")).toHaveTextContent("Tue 8 Dec 08:30, at 127.0.0.1:47800")
  expect(await row("Program file")).toHaveTextContent(SYSTEM.exe)
  expect(await row("Program file")).toHaveTextContent("In its own place")
  expect(await row("Data folder")).toHaveTextContent(SYSTEM.dir)
})

it("says for every part that it works", async () => {
  setup()
  expect(await row("Extension")).toHaveTextContent("In this browser, version 1.3. Heard from Brave 12 s ago.")
  expect(await row("Front app")).toHaveTextContent("Cursor · main.go · last key or move 42 s ago")
  expect(await row("Record")).toHaveTextContent("On. 14 days on disk, 2.1 MB, from 25 Nov.")
  expect(await row("Closing")).toHaveTextContent("Nothing is closed now. 3 sites and no apps are on the list.")
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

it("says in CyberFocus' own window that the extension lives in the browsers", async () => {
  const { unmount } = setup({}, {}, null, undefined, true)
  expect(await row("Extension")).toHaveTextContent("In the browsers that have it: this window needs none. Heard from Brave 12 s ago.")
  unmount()
  setup({ heard: {} }, {}, null, undefined, true)
  expect(await row("Extension")).toHaveTextContent("In the browsers that have it: this window needs none. Not heard from yet.")
})

it("says what does not work, in the part that does not", async () => {
  setup(
    { record: { on: true, paused: 0, fail: true }, heard: {}, closed: true, until: start + 30 * 60_000, why: "block" },
    { front: { app: "", title: "", idle: 0, error: "Access is denied." } },
    null
  )
  expect(await row("Extension")).toHaveTextContent("Not in this browser, so no site is closed here. Blocking shows how to add it.")
  expect(await row("Front app")).toHaveTextContent("Cannot be read: Access is denied.")
  expect(await row("Record")).toHaveTextContent("On, but the last line could not be written.")
  expect(await row("Closing")).toHaveTextContent("Closed until 10:30, for the block.")
})

it("says the record is off or paused", async () => {
  const off = setup({ record: { on: false, paused: 0, fail: false } }, { record: { days: 0, bytes: 0, first: "", last: "" } })
  expect(await row("Record")).toHaveTextContent("Off. Nothing is on disk.")
  off.unmount()
  setup({ record: { on: true, paused: start + 15 * 60_000, fail: false } })
  expect(await row("Record")).toHaveTextContent("Paused until 10:15.")
})

it("switches start at login off and on", async () => {
  const { program, user } = setup()
  const box = await screen.findByRole("checkbox", { name: "Start at login" })
  expect(box).toBeChecked()
  expect(await row("Start at login")).toHaveTextContent("CyberFocus opens when you sign in.")
  await user.click(box)
  expect(program.sent("/api/login")).toEqual([{ on: false }])
  await waitFor(() => expect(box).not.toBeChecked())
  await user.click(box)
  expect(program.sent("/api/login")).toEqual([{ on: false }, { on: true }])
  await waitFor(() => expect(box).toBeChecked())
})

it("says when the login entry starts another copy, when it cannot be changed, and when there is none to change", async () => {
  const other = { can: true, on: true, path: "C:\\Old\\DeepFocus.exe", here: false, error: "" }
  const { program, user, unmount } = setup({}, { login: other })
  expect(await row("Start at login")).toHaveTextContent("It starts another copy: C:\\Old\\DeepFocus.exe. Switch it off and on to point it here.")
  program.refuse = "Start at login could not be changed: Access is denied."
  await user.click(screen.getByRole("checkbox", { name: "Start at login" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("Start at login could not be changed: Access is denied.")
  unmount()
  setup({}, { login: { can: false, on: false, path: "", here: false, error: "" } })
  expect(await row("Start at login")).toHaveTextContent("Not there for this copy.")
  expect(screen.queryByRole("checkbox", { name: "Start at login" })).not.toBeInTheDocument()
})

it("says in plain words whether this copy is the newest", async () => {
  const cases: [Partial<System["update"]>, string][] = [
    [{ token: true, checked: start - 60_000, said: "This is the newest release.", newest: true }, "Up to date. Asked at 09:59."],
    // Asked on another day, the day is said: a computer that slept shows no yesterday as today.
    [{ token: true, checked: start - 26 * 3_600_000, said: "This is the newest release.", newest: true }, "Up to date. Asked Mon 7 Dec 08:00."],
    [{ token: true }, "Not asked yet. Check now asks."],
    // Without a token nothing can be asked, whatever was said before.
    [{ checked: start - 60_000, said: "This is the newest release.", newest: true }, "Whether it is the newest cannot be asked yet: no update token."],
    [{}, "Whether it is the newest cannot be asked yet: no update token."],
    [{ token: true, checked: start, said: "GitHub could not be reached: no network." }, "Not known to be the newest. GitHub could not be reached: no network."],
    [{ token: true, checked: start, said: "Updated at 10:00. The new copy is taking over." }, "A newer version is taking over."],
    [{ can: false, why: "Updates reach a copy installed on Windows. This one runs from where it was put." }, "This copy does not update itself."],
  ]
  for (const [update, words] of cases) {
    const { unmount } = setup({}, { update: { ...SYSTEM.update, ...update } })
    expect(await row("Version")).toHaveTextContent(words)
    unmount()
  }
})

it("keeps a token without showing it again, and checks for an update when asked", async () => {
  const { program, user } = setup()
  expect(await row("Updates")).toHaveTextContent("From nordspike/cyberfocus. No token yet, so nothing is asked.")
  const field = screen.getByLabelText("Update token")
  expect(field).toHaveAttribute("type", "password")
  await user.type(field, "github_pat_TESTONLY{Enter}")
  expect(program.sent("/api/update")).toEqual([{ token: "github_pat_TESTONLY" }])
  await waitFor(() => expect(field).toHaveValue(""))
  expect(await row("Updates")).toHaveTextContent("A token is kept.")
  expect(document.body.textContent).not.toContain("TESTONLY")
  await user.click(screen.getByRole("button", { name: "Check now" }))
  expect(program.sent("/api/update")).toEqual([{ token: "github_pat_TESTONLY" }, { check: true }])
  expect(await row("Updates")).toHaveTextContent("This is the newest release. Asked at 10:00.")
})

it("says why a copy takes no updates, and offers no token field then", async () => {
  const why = "Updates reach a copy installed on Windows. This one runs from where it was put."
  setup({ os: "darwin" }, { os: "darwin", update: { can: false, why, repo: "nordspike/cyberfocus", token: false, checked: 0, said: "", newest: false } })
  expect(await row("Updates")).toHaveTextContent(why)
  expect(screen.queryByLabelText("Update token")).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Check now" })).not.toBeInTheDocument()
})

it("lists what is open now", async () => {
  const { program, user } = setup()
  program.open = {
    at: start,
    windows: [
      { app: "notepad", title: "plan.txt - Notepad" },
      { app: "chrome", title: "" },
    ],
    programs: 213,
    error: "",
  }
  await user.click(await screen.findByRole("button", { name: "Look again" }))
  const open = await screen.findByRole("region", { name: "Open now" })
  await waitFor(() => expect(within(open).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["notepadplan.txt - Notepad", "chrome"]))
  expect(open).toHaveTextContent("2 windows, 213 programs running. Looked at 10:00.")
  expect(open).toHaveTextContent("A browser's titles and a private app's are left out.")
})

it("says that titles are read only while the record runs, when it is paused or off", async () => {
  const { program } = setup({ os: "windows", record: { on: true, paused: start + 600_000, fail: false } }, { os: "windows" })
  program.open = { at: start, windows: [{ app: "notepad", title: "" }], programs: 9, error: "" }
  const open = await screen.findByRole("region", { name: "Open now" })
  await waitFor(() => expect(open).toHaveTextContent("Titles are read only while the record runs."))
  expect(open).not.toHaveTextContent("are left out")
})

it("says the Mac gives no titles, and what the look failed with", async () => {
  const { program, user } = setup({ os: "darwin" }, { os: "darwin" })
  program.open = { at: start, windows: [{ app: "Notes", title: "" }], programs: 80, error: "exit status 1" }
  await user.click(await screen.findByRole("button", { name: "Look again" }))
  const open = await screen.findByRole("region", { name: "Open now" })
  await waitFor(() => expect(open).toHaveTextContent("1 app open, 80 programs running."))
  expect(open).toHaveTextContent("A Mac gives the open apps without their windows' titles.")
  expect(within(open).getByRole("alert")).toHaveTextContent("The look did not go through: exit status 1")
})

it("lists what the program noted, newest first", async () => {
  setup({}, { notes: [{ at: start - 120_000, what: "Update check: No token yet, so nothing is asked." }, { at: start - 60_000, what: "Start at login could not be set: Access is denied." }] })
  const notes = await screen.findByRole("region", { name: "Noted by the program" })
  expect(within(notes).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    "09:59Start at login could not be set: Access is denied.",
    "09:58Update check: No token yet, so nothing is asked.",
  ])
})

it("saves the overview as one file with nothing secret in it", async () => {
  const { saved, user } = setup({}, { update: { ...SYSTEM.update, token: true } })
  await screen.findByText(/programs running/)
  await user.click(await screen.findByRole("button", { name: "Save diagnostics" }))
  expect(saved).toHaveLength(1)
  expect(saved[0][0]).toBe("cyberfocus-diagnostics-2026-12-08.json")
  const file = JSON.parse(saved[0][1])
  expect(file.system.build).toBe("0a1b2c3d4e5f")
  expect(file.system.update.token).toBe(true)
  expect(file.open.programs).toBe(0)
  expect(file.status.os).toBe("darwin")
  expect(file.extension).toBe("1.3")
  expect(saved[0][1]).not.toMatch(/github_pat|ghp_/)
})

it("looks again when asked, and keeps the name it is given", async () => {
  const { program, user } = setup({ who: "Alex" })
  await row("System")
  const asked = () => program.calls.filter((c) => c.path === "/api/system").length
  const before = asked()
  await user.click(screen.getByRole("button", { name: "Look again" }))
  await waitFor(() => expect(asked()).toBe(before + 1))
  const name = screen.getByLabelText("Name")
  expect(name).toHaveValue("Alex")
  await user.clear(name)
  await user.type(name, "Alex Tamm{Enter}")
  expect(program.sent("/api/who")).toEqual([{ name: "Alex Tamm" }])
})

it("says so when the program does not answer", async () => {
  const program = fakeProgram({ now: start })
  program.down = true
  window.location.hash = "#settings"
  render(<App storage={memoryStorage()} clock={() => start} ask={program.ask} />)
  expect(await screen.findByRole("alert")).toHaveTextContent("CyberFocus does not answer.")
})

/** A screen of that many points across and down, each point that many pixels. */
function screenIs(width: number, height: number, ratio: number) {
  Object.defineProperty(window.screen, "width", { configurable: true, value: width })
  Object.defineProperty(window.screen, "height", { configurable: true, value: height })
  Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: ratio })
}

it("saves a wallpaper in this screen's own size: black, with Nordspike's N in the middle", async () => {
  screenIs(1536, 864, 1.25)
  const { user, painted } = setup()
  const paper = await row("Wallpaper")
  expect(paper).toHaveTextContent("Black, with Nordspike's N in the middle, in this screen's size: 1920 × 1080.")
  await user.click(within(paper).getByRole("button", { name: "Save wallpaper" }))
  expect(painted).toEqual([[1920, 1080]])
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

it("says so when the wallpaper could not be made", async () => {
  screenIs(1440, 932, 2)
  const { user, painted } = setup({}, {}, "1.3", () => Promise.reject(new Error("no canvas")))
  await user.click(await screen.findByRole("button", { name: "Save wallpaper" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("The wallpaper could not be made in this browser.")
  expect(painted).toEqual([[2880, 1864]])
})
