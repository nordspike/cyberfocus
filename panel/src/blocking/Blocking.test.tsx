import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import type { Status } from "@/api/program"
import { MIN } from "@/lib/time"
import { fakeProgram, RULE } from "@/test/program"
import { memoryStorage } from "@/test/storage"

const start = new Date(2026, 11, 8, 10).getTime()

function setup(over: Partial<Status> = {}, extension: string | null = "0.1.0", own = false) {
  const program = fakeProgram({ now: start, ...over })
  window.location.hash = "#blocking"
  const view = render(<App storage={memoryStorage()} clock={() => start} ask={program.ask} extension={extension} own={own} />)
  return { program, user: userEvent.setup(), ...view }
}

const names = (list: string) =>
  within(screen.getByRole("list", { name: list }))
    .queryAllByRole("listitem")
    .map((li) => li.querySelector("span")?.textContent)
const site = () => screen.getByRole("textbox", { name: "A site to close" })

it("lists the sites the program closes", async () => {
  setup()
  await screen.findByRole("list", { name: "Sites" })
  expect(names("Sites")).toEqual(["youtube.com", "twitch.tv", "hltv.org"])
  expect(screen.getByText("Closed in every block.")).toBeInTheDocument()
  expect(screen.getByText("No apps on the list.")).toBeInTheDocument()
})

it("adds a site from a link, and keeps the field for the next one", async () => {
  const { program, user } = setup()
  await screen.findByRole("list", { name: "Sites" })
  await user.type(site(), "https://www.reddit.com/r/all{Enter}")
  await waitFor(() => expect(names("Sites")).toEqual(["youtube.com", "twitch.tv", "hltv.org", "reddit.com"]))
  expect(program.sent("/api/rule")).toEqual([{ ...RULE, sites: [...RULE.sites, "https://www.reddit.com/r/all"] }])
  expect(site()).toHaveValue("")
  expect(site()).toHaveFocus()
})

it("adds several sites given at once", async () => {
  const { user } = setup()
  await screen.findByRole("list", { name: "Sites" })
  await user.type(site(), "reddit.com, x.com   9gag.com{Enter}")
  await waitFor(() => expect(names("Sites")).toEqual(["youtube.com", "twitch.tv", "hltv.org", "reddit.com", "x.com", "9gag.com"]))
})

/** The page with a program whose answers on one route travel slowly: held back from `hold()` until `release()`. */
function slow(route: string, holding = true) {
  const program = fakeProgram({ now: start })
  const gate = { holding, open: () => {}, held: Promise.resolve() }
  const hold = () => {
    gate.holding = true
    gate.held = new Promise<void>((ok) => (gate.open = ok))
  }
  if (holding) hold()
  const ask: typeof program.ask = async (path, body) => {
    // The answer is made at once, as the program makes it. Only its way back is slow.
    const answer = await program.ask(path, body)
    if (path === route && gate.holding) await gate.held
    return answer
  }
  window.location.hash = "#blocking"
  render(<App storage={memoryStorage()} clock={() => start} ask={ask} extension="0.1.0" />)
  const release = () => {
    gate.holding = false
    gate.open()
  }
  return { program, user: userEvent.setup(), hold, release }
}

it("takes names typed faster than the program answers: one after the other, none lost, none glued together", async () => {
  const { program, user, release } = slow("/api/rule")
  await screen.findByRole("list", { name: "Sites" })
  await user.type(site(), "reddit.com{Enter}")
  // The field is free at once for the next name.
  expect(site()).toHaveValue("")
  await user.type(site(), "x.com{Enter}")
  expect(site()).toHaveValue("")
  release()
  await waitFor(() => expect(names("Sites")).toEqual([...RULE.sites, "reddit.com", "x.com"]))
  // The second change is made from the list as the first left it.
  expect(program.sent("/api/rule")).toEqual([
    { ...RULE, sites: [...RULE.sites, "reddit.com"] },
    { ...RULE, sites: [...RULE.sites, "reddit.com", "x.com"] },
  ])
})

it("never wipes what was typed since: a refusal that comes late leaves the new words alone", async () => {
  const { user, release } = slow("/api/rule")
  await screen.findByRole("list", { name: "Sites" })
  await user.type(site(), "nothing{Enter}")
  await user.type(site(), "x.c")
  release()
  expect(await screen.findByRole("alert")).toHaveTextContent("Nothing new in that.")
  expect(site()).toHaveValue("x.c")
})

it("keeps a change on screen when an older answer about the list lands after it", async () => {
  const { user, hold, release } = slow("/api/now", false)
  await screen.findByRole("list", { name: "Sites" })
  // The page asks how things stand. That answer is made before the change and lands after it.
  hold()
  document.dispatchEvent(new Event("visibilitychange"))
  await user.type(site(), "reddit.com{Enter}")
  await waitFor(() => expect(names("Sites")).toContain("reddit.com"))
  release()
  await new Promise((ok) => setTimeout(ok, 50))
  expect(names("Sites")).toContain("reddit.com")
})

it("says so when what was typed adds nothing", async () => {
  const { user } = setup()
  await screen.findByRole("list", { name: "Sites" })
  await user.type(site(), "nothing{Enter}")
  expect(await screen.findByRole("alert")).toHaveTextContent("Nothing new in that. A site is a name like youtube.com.")
  expect(site()).toHaveValue("nothing")
  await user.type(site(), "!")
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

it("takes a site off the list while nothing is closed", async () => {
  const { program, user } = setup()
  await screen.findByRole("list", { name: "Sites" })
  await user.click(screen.getByRole("button", { name: "Remove twitch.tv" }))
  await waitFor(() => expect(names("Sites")).toEqual(["youtube.com", "hltv.org"]))
  expect(program.sent("/api/rule")).toEqual([{ ...RULE, sites: ["youtube.com", "hltv.org"] }])
})

it("lets the list only grow while it is closed", async () => {
  const { user } = setup({ closed: true, until: start + 50 * MIN, why: "block" })
  await screen.findByRole("list", { name: "Sites" })
  expect(screen.getByText("Closed until 10:50. The list can grow now, and be cut when it opens.")).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Remove twitch.tv" })).toBeDisabled()
  await user.type(site(), "reddit.com{Enter}")
  await waitFor(() => expect(names("Sites")).toContain("reddit.com"))
})

it("shows the program's own words when it refuses a change", async () => {
  const { program, user } = setup()
  await screen.findByRole("list", { name: "Sites" })
  program.refuse = "Nothing comes off the list while it is closed. It can grow now, and be cut when it opens."
  await user.click(screen.getByRole("button", { name: "Remove twitch.tv" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("Nothing comes off the list while it is closed.")
  expect(names("Sites")).toEqual(["youtube.com", "twitch.tv", "hltv.org"])
})

it("adds an app and takes it off again", async () => {
  const { program, user } = setup()
  await screen.findByRole("list", { name: "Sites" })
  await user.type(screen.getByRole("textbox", { name: "An app to close" }), "Steam{Enter}")
  await waitFor(() => expect(names("Apps")).toEqual(["Steam"]))
  expect(program.sent("/api/rule").at(-1)).toEqual({ ...RULE, apps: ["Steam"] })
  await user.click(screen.getByRole("button", { name: "Remove Steam" }))
  await waitFor(() => expect(screen.getByText("No apps on the list.")).toBeInTheDocument())
})

it("sets the daily hours and clears them", async () => {
  const { program, user } = setup()
  await screen.findByRole("list", { name: "Sites" })
  expect(screen.queryByRole("button", { name: "Clear the hours" })).not.toBeInTheDocument()
  await user.type(screen.getByLabelText("From"), "22:00")
  await user.type(screen.getByLabelText("To"), "08:50")
  await user.click(screen.getByRole("button", { name: "Set the hours" }))
  await waitFor(() => expect(program.sent("/api/rule").at(-1)).toEqual({ ...RULE, from: "22:00", to: "08:50" }))
  expect(await screen.findByText("Closed in every block, and every day from 22:00 to 08:50.")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Clear the hours" }))
  await waitFor(() => expect(program.sent("/api/rule").at(-1)).toEqual(RULE))
  expect(screen.getByLabelText("From")).toHaveValue("")
})

it("says this browser has the extension", async () => {
  setup()
  expect(await screen.findByText("This browser has the CyberFocus extension. Tabs on closed sites are sent back.")).toBeInTheDocument()
  expect(screen.queryByText(/Load unpacked/)).not.toBeInTheDocument()
})

it("gives the steps and the folder when this browser has no extension", async () => {
  setup({}, null)
  const steps = await screen.findByRole("list", { name: "Set up a browser" })
  expect(screen.getByRole("heading", { level: 2, name: "This browser" })).toBeInTheDocument()
  expect(screen.getByText(/This browser has no CyberFocus extension, so sites stay open in it\./)).toBeInTheDocument()
  // The extension reloads this page itself once it is in: no step for that.
  expect(within(steps).getAllByRole("listitem")).toHaveLength(3)
  expect(screen.getByText(/Three steps, once in each browser/)).toBeInTheDocument()
  expect(within(steps).getByText(/This page then reloads by itself/)).toBeInTheDocument()
  expect(within(steps).getByText("/Users/me/Library/Application Support/Deep Focus/extension")).toBeInTheDocument()
  expect(within(steps).getByText(/Load unpacked/)).toBeInTheDocument()
})

it("gives the same steps in CyberFocus' own window, which is no browser and takes no extension", async () => {
  setup({ heard: { Chrome: start - 10_000 } }, null, true)
  const steps = await screen.findByRole("list", { name: "Set up a browser" })
  expect(screen.getByRole("heading", { level: 2, name: "Browsers" })).toBeInTheDocument()
  expect(screen.getByText(/Sites are closed by the CyberFocus extension, in each browser that has it\. Three steps, once in each browser/)).toBeInTheDocument()
  expect(screen.queryByText(/This browser has no/)).not.toBeInTheDocument()
  expect(within(steps).getAllByRole("listitem")).toHaveLength(3)
  expect(within(steps).getByText(/The browser is then named below\./)).toBeInTheDocument()
  expect(within(steps).queryByText(/This page then reloads/)).not.toBeInTheDocument()
  expect(screen.getByText("Chrome: reporting now.")).toBeInTheDocument()
})

it("names the browsers the program hears from", async () => {
  setup({ heard: { Brave: start - 10_000, Chrome: start - 30 * MIN } })
  expect(await screen.findByText("Brave: reporting now.")).toBeInTheDocument()
  expect(screen.getByText("Chrome: last heard from at 09:30.")).toBeInTheDocument()
})

it("says the saved list was set aside when it could not be read", async () => {
  setup({ ruleDamaged: true })
  expect(await screen.findByRole("alert")).toHaveTextContent("The saved list could not be read. It was set aside, and the starter list holds.")
})

it("has no list on a page the app does not serve", () => {
  window.location.hash = "#blocking"
  render(<App storage={memoryStorage()} clock={() => start} ask={null} />)
  expect(screen.getByText("This page is not served by the CyberFocus app, so there is no list here.")).toBeInTheDocument()
  expect(screen.queryByRole("list", { name: "Sites" })).not.toBeInTheDocument()
})

it("tells a Mac how to paste the folder's path, and Windows its own way", async () => {
  const mac = setup({}, null)
  expect(await screen.findByText(/In the file window, Cmd Shift G takes a pasted path\./)).toBeInTheDocument()
  mac.unmount()
  setup({ os: "windows", extDir: "C:\\Users\\me\\AppData\\Local\\Deep Focus\\extension" }, null)
  expect(await screen.findByText(/The file window's address field takes a pasted path\./)).toBeInTheDocument()
  expect(screen.queryByText(/Cmd Shift G/)).not.toBeInTheDocument()
})

it("asks for an app's name the way its system shows it", async () => {
  const mac = setup()
  expect(await screen.findByRole("textbox", { name: "An app to close" })).toHaveAttribute("placeholder", "An app's name, as the Dock shows it")
  mac.unmount()
  setup({ os: "windows" })
  expect(await screen.findByRole("textbox", { name: "An app to close" })).toHaveAttribute("placeholder", "A program's name, like steam")
})

it("puts the list away when the program stops answering, and says so", async () => {
  const { program } = setup()
  await screen.findByRole("list", { name: "Sites" })
  program.down = true
  document.dispatchEvent(new Event("visibilitychange"))
  expect(await screen.findByText("CyberFocus does not answer. Open the CyberFocus app again, then reload this page.")).toBeInTheDocument()
  expect(screen.queryByRole("list", { name: "Sites" })).not.toBeInTheDocument()
})

it("says so when the listed sites are closed in every browser, with no extension", async () => {
  setup({ gate: "proven" }, null, true)
  expect(await screen.findByText("Every browser on this computer: the listed sites are closed by CyberFocus itself, with no extension.")).toBeInTheDocument()
  // Proven, the extension is no longer offered: it is the fallback for a gate that is not.
  expect(screen.queryByRole("list", { name: "Set up a browser" })).not.toBeInTheDocument()
})

it("says why when the computer already has a proxy script of its own", async () => {
  setup({ gate: "other" }, null, true)
  expect(await screen.findByText(/This computer already uses a proxy script of its own, so only a browser with the extension closes sites\./)).toBeInTheDocument()
})
