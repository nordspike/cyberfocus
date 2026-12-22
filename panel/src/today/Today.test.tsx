import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { UserEvent } from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import { memoryStorage } from "@/test/storage"

const start = new Date(2026, 11, 7, 10).getTime()

function setup(storage: Storage | null = memoryStorage()) {
  const time = { now: start }
  const view = render(<App storage={storage} clock={() => time.now} />)
  return { time, storage, user: userEvent.setup(), ...view }
}

const field = () => screen.getByRole("textbox", { name: "A line for today" })
const addLine = (user: UserEvent, text: string) => user.type(field(), `${text}{Enter}`)
const lines = () =>
  within(screen.getByRole("list", { name: "Three lines" }))
    .queryAllByRole("listitem")
    .map((li) => li.querySelector("label")?.textContent)

async function three(user: UserEvent) {
  await addLine(user, "Finish the proposal draft")
  await addLine(user, "Answer the four review requests")
  await addLine(user, "Call the barber")
}

it("shows the date, the empty state and the note about the lock", () => {
  setup()
  expect(screen.getByText("Monday 7 December, 10:00")).toBeInTheDocument()
  expect(screen.getByText("No lines yet. Type the first one now.")).toBeInTheDocument()
  expect(screen.getByText("Nothing closes from this page")).toBeInTheDocument()
  expect(screen.getByText("60 minutes on one small step.")).toBeInTheDocument()
})

it("adds three lines, then hides the field", async () => {
  const { user } = setup()
  await three(user)
  expect(lines()).toEqual(["Finish the proposal draft", "Answer the four review requests", "Call the barber"])
  expect(screen.queryByRole("textbox", { name: "A line for today" })).not.toBeInTheDocument()
  expect(screen.queryByText("No lines yet. Type the first one now.")).not.toBeInTheDocument()
})

it("keeps the field in focus and empty after a line is added, and adds nothing for spaces", async () => {
  const { user } = setup()
  await addLine(user, "Call the barber")
  expect(field()).toHaveValue("")
  expect(field()).toHaveFocus()
  await user.type(field(), "   {Enter}")
  expect(lines()).toEqual(["Call the barber"])
})

it("ticks a line and keeps it across a new mount", async () => {
  const { user, storage, unmount } = setup()
  await addLine(user, "Call the barber")
  await user.click(screen.getByRole("checkbox", { name: "Call the barber" }))
  expect(screen.getByRole("checkbox", { name: "Call the barber" })).toBeChecked()
  unmount()
  setup(storage)
  expect(screen.getByRole("checkbox", { name: "Call the barber" })).toBeChecked()
})

it("moves a line up with its button", async () => {
  const { user } = setup()
  await three(user)
  await user.click(screen.getByRole("button", { name: "Move Call the barber up" }))
  expect(lines()).toEqual(["Finish the proposal draft", "Call the barber", "Answer the four review requests"])
  expect(screen.getByRole("button", { name: "Move Finish the proposal draft up" })).toBeDisabled()
  expect(screen.getByRole("button", { name: "Move Answer the four review requests down" })).toBeDisabled()
})

it("keeps the focus on the moved line, on its other button at the edge", async () => {
  const { user } = setup()
  await three(user)
  await user.click(screen.getByRole("button", { name: "Move Call the barber up" }))
  expect(screen.getByRole("button", { name: "Move Call the barber up" })).toHaveFocus()
  await user.keyboard("{Enter}")
  expect(lines()[0]).toBe("Call the barber")
  expect(screen.getByRole("button", { name: "Move Call the barber down" })).toHaveFocus()
})

it("removes a line and brings it back with Undo", async () => {
  const { user } = setup()
  await three(user)
  await user.click(screen.getByRole("button", { name: "Remove Answer the four review requests" }))
  await waitFor(() => expect(lines()).toEqual(["Finish the proposal draft", "Call the barber"]))
  expect(screen.getByRole("status")).toHaveTextContent("Removed.")
  await user.click(screen.getByRole("button", { name: "Undo" }))
  expect(lines()).toEqual(["Finish the proposal draft", "Answer the four review requests", "Call the barber"])
  await waitFor(() => expect(screen.getByRole("status")).not.toHaveTextContent("Removed."))
})

it("types B and ? into the field without opening anything", async () => {
  const { user } = setup()
  await user.type(field(), "Buy?")
  expect(field()).toHaveValue("Buy?")
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
})

it("B outside a field opens Start a block on the first open line, selected", async () => {
  const { user } = setup()
  await three(user)
  await user.click(screen.getByRole("checkbox", { name: "Finish the proposal draft" }))
  await user.keyboard("b")
  const dialog = screen.getByRole("dialog", { name: "Start a block" })
  const step = within(dialog).getByRole("textbox", { name: "I will" }) as HTMLInputElement
  expect(step).toHaveValue("Answer the four review requests")
  expect(step).toHaveFocus()
  expect([step.selectionStart, step.selectionEnd]).toEqual([0, "Answer the four review requests".length])
})

it("refuses a step under four letters", async () => {
  const { user } = setup()
  await user.click(screen.getByRole("button", { name: "Start a block" }))
  const dialog = screen.getByRole("dialog", { name: "Start a block" })
  await user.type(within(dialog).getByRole("textbox"), "abc")
  await user.click(within(dialog).getByRole("button", { name: /Next/ }))
  expect(within(dialog).getByRole("alert")).toHaveTextContent("Write the step first.")
  expect(screen.getByRole("dialog", { name: "Start a block" })).toBeInTheDocument()
  await user.type(within(dialog).getByRole("textbox"), "d")
  expect(within(dialog).getByRole("alert")).toBeEmptyDOMElement()
})

it("starts the block on Enter, through the ritual's three steps, and closes the dialog", async () => {
  const { user, storage } = setup()
  await user.click(screen.getByRole("button", { name: "Start a block" }))
  const dialog = screen.getByRole("dialog", { name: "Start a block" })
  await user.type(within(dialog).getByRole("textbox"), "Write the three price lines{Enter}{Enter}{Enter}")
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Start a block" })).not.toBeInTheDocument())
  expect(JSON.parse(storage?.getItem("lock-panel") ?? "{}").block.goal).toBe("Write the three price lines")
})

it("Not now closes the dialog and starts nothing", async () => {
  const { user, storage } = setup()
  await user.click(screen.getByRole("button", { name: "Start a block" }))
  await user.click(screen.getByRole("button", { name: "Not now" }))
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(storage?.getItem("lock-panel")).toBeNull()
})

it("? opens Keys, and switching the single keys off stops B", async () => {
  const { user } = setup()
  await user.keyboard("?")
  const dialog = screen.getByRole("dialog", { name: "Keys" })
  await user.click(within(dialog).getByRole("checkbox", { name: "Single keys" }))
  await user.click(within(dialog).getByRole("button", { name: "Close" }))
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  await user.keyboard("b")
  await user.keyboard("?")
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(within(screen.getByRole("button", { name: "Start a block" })).queryByText("B")).not.toBeInTheDocument()
  expect(within(screen.getByRole("button", { name: "Keys" })).queryByText("?")).not.toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Keys" }))
  expect(screen.getByRole("dialog", { name: "Keys" })).toBeInTheDocument()
})

it("shows the key hints while the single keys are on", () => {
  setup()
  expect(within(screen.getByRole("button", { name: "Start a block" })).getByText("B")).toBeInTheDocument()
  expect(within(screen.getByRole("button", { name: "Keys" })).getByText("?")).toBeInTheDocument()
})

it("gives the focus back to the button that opened a dialog", async () => {
  const { user } = setup()
  await user.click(screen.getByRole("button", { name: "Keys" }))
  await user.click(within(screen.getByRole("dialog", { name: "Keys" })).getByRole("button", { name: "Close" }))
  await waitFor(() => expect(screen.getByRole("button", { name: "Keys" })).toHaveFocus())
})

it("leaves Cmd, Ctrl and Alt with B to the browser, and ignores a held key", async () => {
  const { user } = setup()
  await user.keyboard("{Meta>}b{/Meta}")
  await user.keyboard("{Control>}b{/Control}")
  await user.keyboard("{Alt>}b{/Alt}")
  fireEvent.keyDown(document.body, { key: "b", repeat: true })
  fireEvent.keyDown(document.body, { key: "?", repeat: true })
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
})

it("says so when the browser keeps nothing", () => {
  setup(null)
  expect(screen.getByText("This browser keeps nothing for this page. Lines last until the tab closes.")).toBeInTheDocument()
  expect(screen.queryByText(/kept in this browser/)).not.toBeInTheDocument()
})

it("says so when the saved lines could not be read", () => {
  setup(memoryStorage({ "lock-panel": "{oops" }))
  expect(
    screen.getByText("The saved lines could not be read. A copy was kept, and the page starts empty.")
  ).toBeInTheDocument()
})

it("L puts the cursor in the line field, and the key is shown on its button", async () => {
  const { user } = setup()
  expect(within(screen.getByRole("button", { name: "Add the line" })).getByText("L")).toBeInTheDocument()
  await user.keyboard("l")
  expect(field()).toHaveFocus()
  expect(field()).toHaveValue("")
})

it("leaves L alone when the single keys are off, and when Cmd is held", async () => {
  const { user } = setup()
  await user.keyboard("{Meta>}l{/Meta}")
  expect(field()).not.toHaveFocus()
  await user.click(screen.getByRole("button", { name: "Keys" }))
  await user.click(screen.getByRole("checkbox", { name: "Single keys" }))
  await user.click(screen.getByRole("button", { name: "Close" }))
  await user.keyboard("l")
  expect(field()).not.toHaveFocus()
  expect(within(screen.getByRole("button", { name: "Add the line" })).queryByText("L")).not.toBeInTheDocument()
})

it("Enter in the empty line field opens Start a block: a line and its block take five presses of Enter", async () => {
  const { user } = setup()
  expect(field()).toHaveAttribute("placeholder", "A line for today")
  await addLine(user, "Finish the proposal draft")
  expect(field()).toHaveAttribute("placeholder", "Another line, or Enter to start a block")
  await user.keyboard("{Enter}")
  const dialog = screen.getByRole("dialog", { name: "Start a block" })
  expect(within(dialog).getByRole("textbox", { name: "I will" })).toHaveValue(
    "Finish the proposal draft"
  )
  await user.keyboard("{Enter}{Enter}{Enter}")
  expect(await screen.findByRole("dialog", { name: "Block" })).toBeInTheDocument()
})

it("gives the line field its focus back when Start a block, opened from it, is closed", async () => {
  const { user } = setup()
  await addLine(user, "Finish the proposal draft")
  await user.keyboard("{Enter}")
  await user.click(within(screen.getByRole("dialog", { name: "Start a block" })).getByRole("button", { name: "Not now" }))
  await waitFor(() => expect(field()).toHaveFocus())
  expect(lines()).toEqual(["Finish the proposal draft"])
})

it("moves the focus to Start a block when the third line hides the field", async () => {
  const { user } = setup()
  await three(user)
  expect(screen.getByRole("button", { name: "Start a block" })).toHaveFocus()
})
