import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import { KEY } from "@/state/persist"
import { fresh } from "@/state/reduce"
import { fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"

import type { TaskList } from "./Tasks"

// Tuesday 8 December 2026, 10:00.
const start = new Date(2026, 11, 8, 10).getTime()
const on = (day: number, hour = 9) => new Date(2026, 11, day, hour).getTime()
const TASKS = [
  { id: "t1", title: "Send the roofer's offer", due: on(5), who: "m-karl" },
  { id: "t2", title: "Call the garage back", due: on(8, 16), who: "m-karl" },
  { id: "t3", title: "Draft the landing page", due: on(9), who: "m-karl" },
  { id: "t4", title: "Collect the photos", due: on(17), who: "m-dan" },
  { id: "t5", title: "Tidy the pipeline", due: 0, who: "" },
]
const PEOPLE = [
  { id: "m-dan", name: "Sam T" },
  { id: "m-karl", name: "Alex Mets" },
]
const A_KEY = "a-key-made-up-for-this-test"

/** The Tasks screen over a program that holds a key and Alex's choice, unless told otherwise. `lines` are on Today already. */
function setup(crm: Partial<TaskList> = {}, lines: string[] = []) {
  const program = fakeProgram({ now: start })
  program.crm = { ...program.crm, on: true, who: "m-karl", tasks: TASKS, people: PEOPLE, at: start - 2 * 60_000, ...crm }
  const state = { ...fresh(start), seq: lines.length, lines: lines.map((text, i) => ({ id: `l${i + 1}`, text, done: false, since: "2026-12-08" })) }
  const storage = memoryStorage({ [KEY]: JSON.stringify(state) })
  window.location.hash = "#tasks"
  const view = render(<App storage={storage} clock={() => start} ask={program.ask} />)
  return { program, storage, user: userEvent.setup(), ...view }
}
const list = () => screen.findByRole("list", { name: "Open tasks" })
const rows = async () => within(await list()).getAllByRole("listitem").map((li) => li.textContent)

it("is the sixth place, under the number 6, and Settings is the seventh", async () => {
  window.location.hash = ""
  const user = userEvent.setup()
  render(<App storage={memoryStorage()} clock={() => start} ask={fakeProgram({ now: start }).ask} />)
  const nav = screen.getByRole("navigation", { name: "Screens" })
  expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Today1", "Week2", "Blocking3", "Music4", "Notes5", "Tasks6", "Settings7", "Guide8"])
  await user.keyboard("6")
  expect(await screen.findByRole("heading", { level: 1, name: "Tasks" })).toHaveFocus()
  await waitFor(() => expect(document.title).toBe("Tasks · CyberFocus"))
  await user.keyboard("7")
  expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toHaveFocus()
})

it("asks for the CRM key once, hides it as it is typed, and then shows the tasks", async () => {
  const { program, user } = setup({ on: false, who: "" })
  const field = await screen.findByLabelText("CRM key")
  // Hidden, and yet no password field: a browser offers to save those, and the key belongs in the program's file alone.
  expect(field).toHaveAttribute("type", "text")
  expect(field).toHaveAttribute("autocomplete", "off")
  expect(field.className).toContain("[-webkit-text-security:disc]")
  expect(screen.getByText(/from the CRM at crm\.nordspike\.com/)).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Connect" })).toBeDisabled()
  expect(screen.queryByRole("list", { name: "Open tasks" })).not.toBeInTheDocument()
  await user.type(field, ` ${A_KEY} {Enter}`)
  expect(program.sent("/api/tasks")).toEqual([{ key: A_KEY }])
  expect(await rows()).toHaveLength(5)
  expect(screen.queryByLabelText("CRM key")).not.toBeInTheDocument()
  expect(document.body.innerHTML).not.toContain(A_KEY)
})

it("lists the chosen person's open tasks with when each is due", async () => {
  setup()
  expect(await rows()).toEqual(["Send the roofer's offer3 days late", "Call the garage backToday", "Draft the landing pageTomorrow"])
  expect(screen.getByText("3 open tasks")).toBeInTheDocument()
  expect(screen.getByText("From crm.example.com, Tue 8 Dec 09:58.")).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Alex Mets" })).toHaveAttribute("aria-pressed", "true")
  expect(screen.getByRole("button", { name: "Everyone" })).toHaveAttribute("aria-pressed", "false")
})

it("shows another person's tasks, or everyone's, at a click", async () => {
  const { program, user } = setup()
  await user.click(await screen.findByRole("button", { name: "Everyone" }))
  expect(program.sent("/api/tasks")).toEqual([{ who: "all" }])
  expect(await screen.findByText("5 open tasks")).toBeInTheDocument()
  expect((await rows()).slice(3)).toEqual(["Collect the photosThu 17 Dec", "Tidy the pipeline"])
  await user.click(screen.getByRole("button", { name: "Sam T" }))
  await waitFor(async () => expect(await rows()).toEqual(["Collect the photosThu 17 Dec"]))
  expect(screen.getByRole("button", { name: "Sam T" })).toHaveAttribute("aria-pressed", "true")
})

const GARAGE = "Ring him before four.\n\n## Step 1\n1. Find the **number**.\n2. Call the garage.\n- [x] Ask for a time\n\nDone when: he has a time."
/** The Tasks screen with the garage task open. */
async function opened(crm: Partial<TaskList> = {}, lines: string[] = [], body = GARAGE) {
  const all = setup(crm, lines)
  all.program.bodies = { t2: body, t4: "1. Ask the owner." }
  await all.user.click(within(await list()).getByRole("button", { name: /Call the garage back/ }))
  await screen.findByRole("heading", { level: 2, name: "Call the garage back" })
  return all
}
const taskSent = (program: ReturnType<typeof fakeProgram>) => program.sent("/api/task").slice(1)

it("opens a task at a click, with its text, its steps and the way back", async () => {
  const { user } = await opened()
  expect(screen.getByText("Ring him before four.")).toBeInTheDocument()
  expect(screen.getByRole("heading", { level: 3, name: "Step 1" })).toBeInTheDocument()
  // A step is a tick box, named by its words without the marks around them.
  expect(screen.getByRole("checkbox", { name: "Find the number." })).not.toBeChecked()
  expect(screen.getByRole("checkbox", { name: "Ask for a time" })).toBeChecked()
  expect(screen.getByText("number").tagName).toBe("STRONG")
  expect(screen.queryByRole("list", { name: "Open tasks" })).not.toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "All tasks" }))
  expect(await rows()).toHaveLength(3)
})

it("ticks a step in the CRM's own text", async () => {
  const { user, program } = await opened()
  await user.click(screen.getByRole("checkbox", { name: "Call the garage." }))
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Call the garage." })).toBeChecked())
  expect(taskSent(program)).toEqual([{ id: "t2", tick: { line: 4, was: "2. Call the garage.", on: true } }])
  expect(program.bodies.t2.split("\n")[4]).toBe("2. [x] Call the garage.")
  await user.click(screen.getByRole("checkbox", { name: "Ask for a time" }))
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Ask for a time" })).not.toBeChecked())
})

it("shows the task anew when it changed in the CRM meanwhile", async () => {
  const { user, program } = await opened()
  program.bodies.t2 = "1. Something else now."
  await user.click(screen.getByRole("checkbox", { name: "Call the garage." }))
  expect(await screen.findByText("The task changed in the CRM meanwhile, so nothing was ticked. It is shown anew.")).toBeInTheDocument()
  expect(await screen.findByRole("checkbox", { name: "Something else now." })).toBeInTheDocument()
})

it("ticks the task done, and it leaves the list", async () => {
  const { user, program } = await opened()
  await user.click(screen.getByRole("button", { name: "Mark done" }))
  expect(await screen.findByRole("button", { name: "Open it again" })).toBeInTheDocument()
  expect(taskSent(program)).toEqual([{ id: "t2", done: true }])
  await user.click(screen.getByRole("button", { name: "All tasks" }))
  await waitFor(async () => expect(await rows()).toHaveLength(2))
})

it("puts a note under the task, the newest on top, with its time and name", async () => {
  const { user, program } = await opened({}, [], `${GARAGE}\n\n## Notes\n\n**7 Dec 2026 09:00 · Alex**\n\nNobody answered.`)
  const notes = screen.getByRole("region", { name: "Notes" })
  expect(within(notes).getByText("Nobody answered.")).toBeInTheDocument()
  const field = within(notes).getByRole("textbox", { name: "A note under this task" })
  expect(within(notes).getByRole("button", { name: "Add the note" })).toBeDisabled()
  await user.type(field, "He comes Friday at ten.")
  await user.click(within(notes).getByRole("button", { name: "Add the note" }))
  expect(await within(notes).findByText("He comes Friday at ten.")).toBeInTheDocument()
  expect(taskSent(program)).toEqual([{ id: "t2", note: "He comes Friday at ten." }])
  expect(field).toHaveValue("")
  const stamps = within(notes).getAllByText(/Dec 2026/).map((e) => e.textContent)
  expect(stamps).toEqual(["8 Dec 2026 10:00 · Alex", "7 Dec 2026 09:00 · Alex"])
  // The notes are not shown a second time in the task's text above.
  expect(screen.getAllByText("Nobody answered.")).toHaveLength(1)
})

it("shows the points of a note as words, and the steps of a text with Windows line ends as tick boxes", async () => {
  await opened({}, [], "1. First\r\n- [ ]\r\n\r\n## Notes\r\n\r\n- Bought the part")
  expect(screen.getAllByRole("checkbox")).toHaveLength(2)
  expect(screen.getByRole("checkbox", { name: "First" })).toBeInTheDocument()
  expect(screen.getByText("- Bought the part")).toBeInTheDocument()
})

it("keeps the note he typed when the CRM does not take it", async () => {
  const { user, program } = await opened()
  const field = screen.getByRole("textbox", { name: "A note under this task" })
  await user.type(field, "Still here")
  program.refuse = "The CRM refused the key: Permission denied."
  await user.click(screen.getByRole("button", { name: "Add the note" }))
  expect(await screen.findByText("The CRM refused the key: Permission denied.")).toBeInTheDocument()
  expect(field).toHaveValue("Still here")
})

it("puts the open task on Today's lines, and only once", async () => {
  const { user, storage } = await opened()
  await user.click(screen.getByRole("button", { name: "Put on Today" }))
  const saved = JSON.parse(storage.getItem(KEY)!) as { lines: { text: string }[] }
  expect(saved.lines.map((l) => l.text)).toEqual(["Call the garage back"])
  expect(screen.queryByRole("button", { name: "Put on Today" })).not.toBeInTheDocument()
  expect(screen.getByText("On Today")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "All tasks" }))
  expect(await rows()).toContain("Call the garage backOn Today")
})

it("takes no task onto Today while its three lines are full, and says why", async () => {
  await opened({}, ["One", "Two", "Three"])
  expect(screen.queryByRole("button", { name: "Put on Today" })).not.toBeInTheDocument()
  expect(screen.getByText("Today's three lines are full.")).toBeInTheDocument()
})

it("shows another person's task to read, with nothing to change", async () => {
  const { user, program } = setup({ who: "all" })
  program.bodies = { t4: "1. Ask the owner." }
  await user.click(within(await list()).getByRole("button", { name: /Collect the photos/ }))
  expect(await screen.findByRole("checkbox", { name: "Ask the owner." })).toBeDisabled()
  expect(screen.queryByRole("button", { name: "Mark done" })).not.toBeInTheDocument()
  expect(screen.queryByRole("textbox", { name: "A note under this task" })).not.toBeInTheDocument()
  expect(screen.getByText("To read only: it is not assigned to the name picked under Whose tasks.")).toBeInTheDocument()
})

it("says so when a task cannot be opened, and stays on the list", async () => {
  const { user, program } = setup()
  program.crm = { ...program.crm, tasks: program.crm.tasks.filter((t) => t.id !== "t2") }
  await user.click(within(await list()).getByRole("button", { name: /Call the garage back/ }))
  expect(await screen.findByText("The CRM answered 404.")).toBeInTheDocument()
  expect(await list()).toBeInTheDocument()
})

it("numbers the people it was given no names for, and says why they have none", async () => {
  setup({ who: "", people: [{ id: "m-dan", name: "" }, { id: "m-karl", name: "" }] })
  expect(await screen.findByRole("button", { name: "Person 1" })).toHaveAttribute("aria-pressed", "false")
  expect(screen.getByRole("button", { name: "Person 2" })).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Everyone" })).toHaveAttribute("aria-pressed", "true")
  expect(screen.getByText("The key may not read the CRM's people, so they have no names here.")).toBeInTheDocument()
})

it("says what the CRM said, over the list it still has", async () => {
  setup({ said: "The CRM answered 500: Something broke." })
  expect(await screen.findByRole("alert")).toHaveTextContent("The CRM answered 500: Something broke.")
  expect(await rows()).toHaveLength(3)
})

it("offers the key field again when the CRM refuses the key", async () => {
  const { program, user } = setup({ said: "The CRM refused the key: Token invalid.", tasks: [], people: [] })
  expect(await screen.findByRole("alert")).toHaveTextContent("The CRM refused the key: Token invalid.")
  await user.type(screen.getByLabelText("CRM key"), `${A_KEY}{Enter}`)
  expect(program.sent("/api/tasks")).toEqual([{ key: A_KEY }])
})

it("says there are none when there are none", async () => {
  setup({ who: "m-dan", tasks: [] })
  expect(await screen.findByText("No open tasks.")).toBeInTheDocument()
  expect(screen.queryByRole("list", { name: "Open tasks" })).not.toBeInTheDocument()
})

it("asks the CRM again at Refresh", async () => {
  const { program, user } = setup()
  await user.click(await screen.findByRole("button", { name: "Refresh" }))
  expect(program.sent("/api/tasks")).toEqual([{ fresh: true }])
})

it("forgets the key only at a second click", async () => {
  const { program, user } = setup()
  await user.click(await screen.findByRole("button", { name: "Disconnect" }))
  expect(program.sent("/api/tasks")).toEqual([])
  await user.click(screen.getByRole("button", { name: "Forget the key on this computer" }))
  expect(program.sent("/api/tasks")).toEqual([{ key: "" }])
  expect(await screen.findByLabelText("CRM key")).toBeInTheDocument()
})

it("says so when the program does not take the key", async () => {
  const { program, user } = setup({ on: false, who: "" })
  program.refuse = "That is not a key the CRM gives, or not one of its people."
  await user.type(await screen.findByLabelText("CRM key"), "two words{Enter}")
  expect(await screen.findByText("That is not a key the CRM gives, or not one of its people.")).toBeInTheDocument()
  expect(screen.getByLabelText("CRM key")).toBeInTheDocument()
})

it("has no task list in a copy opened from disk", async () => {
  window.location.hash = "#tasks"
  render(<App storage={memoryStorage()} clock={() => start} ask={null} />)
  expect(await screen.findByText("This page is not served by the CyberFocus app, so there is no task list here.")).toBeInTheDocument()
})
