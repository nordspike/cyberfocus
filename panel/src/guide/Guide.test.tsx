import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, it } from "vitest"

import { App } from "@/App"
import { fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"

// Tuesday 8 December 2026, 10:00.
const start = new Date(2026, 11, 8, 10).getTime()

function setup(hash = "#guide") {
  window.location.hash = hash
  return render(<App storage={memoryStorage()} clock={() => start} ask={fakeProgram({ now: start }).ask} />)
}
const part = (name: string) => screen.getByRole("region", { name })

afterEach(() => void Reflect.deleteProperty(window.navigator, "platform"))

it("is the last place, under the number 8, after Settings", async () => {
  setup("")
  const user = userEvent.setup()
  const nav = screen.getByRole("navigation", { name: "Screens" })
  expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual([
    "Today1",
    "Week2",
    "Blocking3",
    "Music4",
    "Notes5",
    "Tasks6",
    "Settings7",
    "Guide8",
  ])
  await user.keyboard("8")
  expect(await screen.findByRole("heading", { level: 1, name: "Guide" })).toHaveFocus()
  expect(document.title).toBe("Guide · CyberFocus")
})

it("has a part for the day, for each screen that needs words, and for this computer", () => {
  setup()
  expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
    "The day",
    "Notes",
    "Tasks",
    "Blocking",
    "The record",
    "Updates",
    "On Windows",
    "When a part does not work",
  ])
})

it("says how a day goes, with the keys", () => {
  setup()
  expect(part("The day")).toHaveTextContent("Today holds three lines at most: the steps that matter today.")
  expect(part("The day")).toHaveTextContent("B starts a block on one step.")
  expect(part("The day")).toHaveTextContent("? lists every key.")
})

it("says how a picture gets into a note, in the keys of this keyboard", () => {
  setup()
  expect(part("Notes")).toHaveTextContent("A picture is pasted in, or its file is dropped on the page.")
  expect(part("Notes")).toHaveTextContent("A piece of the screen: Win Shift S, then Ctrl V.")
  expect(part("Notes")).toHaveTextContent("A deleted note has Undo for a moment. It is set aside on the disk, never thrown away.")
  expect(part("Notes")).toHaveTextContent("Notes stay on this computer, and are in no report.")
})

it("names a Mac's own keys on a Mac", () => {
  Object.defineProperty(window.navigator, "platform", { value: "MacIntel", configurable: true })
  setup()
  expect(part("Notes")).toHaveTextContent("A piece of the screen: Ctrl Shift Cmd 4, then Cmd V.")
})

it("says that a task is opened, ticked and noted, and that this is kept in the CRM", async () => {
  setup()
  expect(part("Tasks")).toHaveTextContent("A press opens a task. Tick its steps as you go, write a note under it, and mark it done at the end.")
  expect(part("Tasks")).toHaveTextContent("All of it is kept in the CRM")
})

it("says what the record holds and what it never holds", () => {
  setup()
  expect(part("The record")).toHaveTextContent("Never the keys you press, never what is on a page, never a private window.")
  // What the file he is asked to send holds, in full.
  expect(part("The record")).toHaveTextContent(
    "Save a report writes one file: the record of the last four weeks, your blocks and lines, and the windows open at that moment with their titles."
  )
  expect(part("The record")).toHaveTextContent("The app sends the record nowhere: the file is yours to send.")
})

it("says how to tell that this copy is the newest", () => {
  setup()
  expect(part("Updates")).toHaveTextContent("once the update token is kept in Settings")
  expect(part("Updates")).not.toHaveTextContent("Nothing is asked of you")
  expect(part("Updates")).toHaveTextContent("Settings says under Version whether this copy is up to date, and Check now asks at once.")
})

it("says how it gets onto the taskbar on Windows, and that it opens at sign-in", () => {
  setup()
  expect(part("On Windows")).toHaveTextContent("CyberFocus opens when you sign in, for as long as Start at login is on in Settings.")
  expect(part("On Windows")).toHaveTextContent("To keep it on the taskbar: open Start, type CyberFocus, right-click it and choose Pin to taskbar.")
})

it("says where to look and what to send when a part does not work", () => {
  setup()
  expect(part("When a part does not work")).toHaveTextContent(
    "Save diagnostics, at its foot, makes one file of what that page shows, the open windows and their titles among it. No token and no key is in it."
  )
})

it("says how a block starts and ends: the ritual and the reward", () => {
  setup()
  expect(part("The day")).toHaveTextContent("B or Enter opens the ritual: what you will do and for how long, the first two minutes, the room.")
  expect(part("The day")).toHaveTextContent("A block that ends with an end word ends with a chime, the week's count and a line to say out loud.")
  expect(part("Blocking")).toHaveTextContent("Settings, Make blocking work: the hours, the proof that your browser obeys, and the apps to close.")
})
