import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import { App } from "@/App"
import type { Status } from "@/api/program"
import { fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"

import type { Note } from "./useNotebook"

// Tuesday 8 December 2026, 10:00.
const start = new Date(2026, 11, 8, 10).getTime()
const note = (id: string, text: string, minutesAgo: number): Note => ({ id, text, made: start - minutesAgo * 60_000, changed: start - minutesAgo * 60_000 })
/** The name the stand-in program gives its n-th picture. */
const pic = (n: number) => `${String(n).padStart(32, "0")}.png`
const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], "image.png", { type: "image/png" })
const PNG_URL = `data:image/png;base64,${btoa("\x89PNG\r\n\x1a\n\x01\x02\x03")}`
const clip = (files: File[], text = "") => ({ clipboardData: { files, getData: (kind: string) => (kind === "text/plain" ? text : "") } })
const dropped = (...files: File[]) => ({ dataTransfer: { files, types: ["Files"] } })
const rows = () => within(screen.getByRole("list", { name: "Notes" })).getAllByRole("button")
const SLOW = { timeout: 3000 }

function setup(notes: Note[] = [], over: Partial<Status> = {}, unread = 0) {
  const program = fakeProgram({ now: start, ...over })
  program.notes = notes
  program.unreadNotes = unread
  const reloads: number[] = []
  window.location.hash = "#notes"
  const view = render(<App storage={memoryStorage()} clock={() => start} ask={program.ask} reload={() => reloads.push(1)} />)
  return { program, reloads, user: userEvent.setup(), ...view }
}

it("is the fifth place, under the number 5, before Tasks, Settings and the Guide", async () => {
  window.location.hash = ""
  const user = userEvent.setup()
  render(<App storage={memoryStorage()} clock={() => start} ask={fakeProgram({ now: start }).ask} />)
  const nav = screen.getByRole("navigation", { name: "Screens" })
  expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Today1", "Week2", "Blocking3", "Music4", "Notes5", "Tasks6", "Settings7", "Guide8"])
  await user.keyboard("5")
  expect(await screen.findByRole("heading", { level: 1, name: "Notes" })).toHaveFocus()
  await user.keyboard("7")
  expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toHaveFocus()
})

it("lists what is written down, newest first, with the newest open", async () => {
  setup([note("a1", "Older note\nwith a second line", 60), note("b2", "Offer first\nprice last", 5)])
  await screen.findByRole("list", { name: "Notes" })
  expect(rows().map((b) => b.textContent)).toEqual(["Offer first09:55 price last", "Older note09:00 with a second line"])
  expect(rows()[0]).toHaveAttribute("aria-current", "true")
  // The first line is the title, in a field of its own over the rest; over both stands when the note last changed.
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Offer first")
  expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue("price last")
  expect(screen.getByText("Tuesday 8 December, 09:55")).toBeInTheDocument()
  // The window's name is what the record may see of it: it never carries a note's words.
  expect(document.title).toBe("Notes · CYBERFOCUS")
  expect(screen.getByText("Kept on this computer only. No part of the record, and in no report.")).toBeInTheDocument()
})

it("opens another note on a press", async () => {
  const { user } = setup([note("a1", "Older note", 60), note("b2", "Offer first", 5)])
  await user.click(await screen.findByRole("button", { name: /Older note/ }))
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Older note")
  expect(rows()[1]).toHaveAttribute("aria-current", "true")
})

it("says the time of a note changed today, and the day of an older one", async () => {
  setup([note("a1", "Old", 26 * 60), note("b2", "New", 5)])
  await screen.findByRole("list", { name: "Notes" })
  expect(rows().map((b) => b.textContent)).toEqual(["New09:55", "OldMon 7 Dec"])
})

it("keeps a new note once he stops writing, and names it by its first line", async () => {
  const { program, user } = setup()
  expect(await screen.findByText("Nothing is written down yet.")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "New note" }))
  const field = await screen.findByRole("textbox", { name: "Title" })
  await waitFor(() => expect(field).toHaveFocus())
  // Enter ends the title: he writes on in the text under it.
  await user.keyboard("Offer first{Enter}price last")
  await waitFor(() => expect(program.notes[0]?.text).toBe("Offer first\nprice last"), SLOW)
  expect(field).toHaveValue("Offer first")
  expect(screen.getByRole("textbox", { name: "Note" })).toHaveFocus()
  // What he wrote went as a whole, not a letter at a time.
  expect(program.sent("/api/notes")).toEqual([
    { id: "", text: "" },
    { id: "n1", text: "Offer first\nprice last" },
  ])
  expect(rows()[0]).toHaveTextContent("Offer first")
  await waitFor(() => expect(screen.queryByText(/saving/)).not.toBeInTheDocument())
})

it("opens the empty note that is already there instead of making another", async () => {
  const { program, user } = setup([note("a1", "", 5), note("b2", "Words", 1)])
  await user.click(await screen.findByRole("button", { name: "New note" }))
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("")
  expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue("")
  expect(rows()[1]).toHaveAttribute("aria-current", "true")
  expect(program.sent("/api/notes")).toEqual([])
})

it("finds the notes that hold what he searches for", async () => {
  const { user } = setup([note("a1", "Pricing\nAlways the offer first", 9), note("b2", "Cold email\nno apologies", 5)])
  const search = await screen.findByRole("searchbox", { name: "Search the notes" })
  await user.type(search, "OFFER")
  expect(rows().map((b) => b.textContent)).toEqual([expect.stringContaining("Pricing")])
  await user.type(search, "x")
  expect(screen.getByText("No note holds “OFFERx”.")).toBeInTheDocument()
})

it("a pasted picture is kept by the program and stands in the note where the caret was", async () => {
  const { program, user } = setup([note("a1", "Offer\nBefore after", 5)])
  const field = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Note" })
  await user.click(field)
  field.setSelectionRange(6, 6)
  expect(fireEvent.paste(field, clip([png()]))).toBe(false)
  expect(await screen.findByRole("img", { name: "Picture 1" })).toHaveAttribute("src", PNG_URL)
  expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue("Before")
  // The caret is under the picture, where he writes on.
  const under = screen.getByRole("textbox", { name: "Note, part 2" })
  expect(under).toHaveValue(" after")
  await waitFor(() => expect(under).toHaveFocus())
  await waitFor(() => expect(program.notes[0].text).toBe(`Offer\nBefore\n![](${pic(1)})\n after`), SLOW)
  expect(program.sent("/api/notes/pic")).toHaveLength(1)
})

it("a picture pasted with the caret in the title stands under the title", async () => {
  const { program } = setup([note("a1", "Offer\nprice", 5)])
  expect(fireEvent.paste(await screen.findByRole("textbox", { name: "Title" }), clip([png()]))).toBe(false)
  await waitFor(() => expect(program.notes[0].text).toBe(`Offer\n![](${pic(1)})\nprice`), SLOW)
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Offer")
  expect(program.sent("/api/notes/pic")).toHaveLength(1)
})

it("Enter over chosen words in the title takes them away, and the rest goes down", async () => {
  const { program, user } = setup([note("a1", "Offer first here\nprice", 5)])
  const title = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Title" })
  await user.click(title)
  title.setSelectionRange(5, 11)
  await user.keyboard("{Enter}")
  expect(title).toHaveValue("Offer")
  expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue(" here\nprice")
  await waitFor(() => expect(program.notes[0].text).toBe("Offer\n here\nprice"), SLOW)
})

it("an Enter that ends a word being composed is the keyboard's own", async () => {
  setup([note("a1", "Offer first\nprice", 5)])
  const title = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Title" })
  title.setSelectionRange(5, 5)
  expect(fireEvent.keyDown(title, { key: "Enter", isComposing: true })).toBe(true)
  expect(title).toHaveValue("Offer first")
  expect(fireEvent.keyDown(title, { key: "Enter" })).toBe(false)
  expect(title).toHaveValue("Offer")
})

it("a note that begins with a picture takes a title over it", async () => {
  const { program, user } = setup([note("a1", `![](${pic(1)})\nend`, 5)])
  program.pics[pic(1)] = { type: "image/png", data: "AAAA" }
  await user.type(await screen.findByRole("textbox", { name: "Title" }), "Top")
  await waitFor(() => expect(program.notes[0].text).toBe(`Top\n![](${pic(1)})\nend`), SLOW)
  await user.type(screen.getByRole("textbox", { name: "Note" }), "x")
  await waitFor(() => expect(program.notes[0].text).toBe(`Top\nx\n![](${pic(1)})\nend`), SLOW)
})

it("Enter inside the title takes the rest of the line down, and Backspace at the text's start takes it up again", async () => {
  const { user } = setup([note("a1", "Offer first\nprice last", 5)])
  const title = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Title" })
  const text = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" })
  await user.click(title)
  title.setSelectionRange(5, 5)
  await user.keyboard("{Enter}")
  expect(title).toHaveValue("Offer")
  expect(text).toHaveValue(" first\nprice last")
  await waitFor(() => expect(text).toHaveFocus())
  expect(text.selectionStart).toBe(0)
  await user.keyboard("{Backspace}")
  expect(title).toHaveValue("Offer first")
  expect(text).toHaveValue("price last")
  await waitFor(() => expect(title).toHaveFocus())
  expect(title.selectionStart).toBe(5)
})

it("the caret passes from the title's end to the text and back", async () => {
  const { user } = setup([note("a1", "Offer\nprice", 5)])
  const title = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Title" })
  const text = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" })
  await user.click(title)
  title.setSelectionRange(5, 5)
  await user.keyboard("{ArrowDown}")
  expect(text).toHaveFocus()
  expect(text.selectionStart).toBe(0)
  await user.keyboard("{ArrowUp}")
  expect(title).toHaveFocus()
  expect(title.selectionStart).toBe(5)
  // Inside the title the arrows are the field's own.
  title.setSelectionRange(2, 2)
  await user.keyboard("{ArrowDown}")
  expect(title).toHaveFocus()
})

it("a letter in the title or in the text leaves every other part of the note as it was", async () => {
  const { program, user } = setup([note("a1", `Offer\nprice\n![](${pic(1)})\nend`, 5)])
  program.pics[pic(1)] = { type: "image/png", data: "AAAA" }
  await user.type(await screen.findByRole("textbox", { name: "Title" }), "s")
  await waitFor(() => expect(program.notes[0].text).toBe(`Offers\nprice\n![](${pic(1)})\nend`), SLOW)
  await user.type(screen.getByRole("textbox", { name: "Note" }), " last")
  await waitFor(() => expect(program.notes[0].text).toBe(`Offers\nprice last\n![](${pic(1)})\nend`), SLOW)
  await user.type(screen.getByRole("textbox", { name: "Note, part 2" }), "s")
  await waitFor(() => expect(program.notes[0].text).toBe(`Offers\nprice last\n![](${pic(1)})\nends`), SLOW)
  // The text under the title taken away whole: the title and what follows the picture stay.
  await user.clear(screen.getByRole("textbox", { name: "Note" }))
  await waitFor(() => expect(program.notes[0].text).toBe(`Offers\n![](${pic(1)})\nends`), SLOW)
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Offers")
})

it("Delete at the title's end takes the first line of the text up", async () => {
  const { user } = setup([note("a1", "Offer\n first\nprice last", 5)])
  const title = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Title" })
  await user.click(title)
  title.setSelectionRange(5, 5)
  await user.keyboard("{Delete}")
  expect(title).toHaveValue("Offer first")
  expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue("price last")
  await waitFor(() => expect(title).toHaveFocus())
  expect(title.selectionStart).toBe(5)
})

it("a picture pasted with no field in focus goes to the end of the open note, and pasted words are left alone", async () => {
  const { program } = setup([note("a1", "Words", 5)])
  await screen.findByRole("textbox", { name: "Title" })
  expect(fireEvent.paste(document.body, clip([png()], "the words"))).toBe(true)
  expect(program.sent("/api/notes/pic")).toEqual([])
  expect(fireEvent.paste(document.body, clip([png()]))).toBe(false)
  expect(await screen.findByRole("img", { name: "Picture 1" })).toBeInTheDocument()
  await waitFor(() => expect(program.notes[0].text).toBe(`Words\n![](${pic(1)})`), SLOW)
  // One paste, one picture.
  expect(program.sent("/api/notes/pic")).toHaveLength(1)
})

it("of lines put into the title the first stays the title, and the others go under it", async () => {
  const { program } = setup([note("a1", "Offer\nprice", 5)])
  const title = await screen.findByRole("textbox", { name: "Title" })
  fireEvent.change(title, { target: { value: "One\nTwo" } })
  expect(title).toHaveValue("One")
  expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue("Two\nprice")
  await waitFor(() => expect(program.notes[0].text).toBe("One\nTwo\nprice"), SLOW)
})

it("text written under an empty title leaves the title's line empty, and the list names the note by its words", async () => {
  const { program, user } = setup([note("a1", "", 5)])
  await user.type(await screen.findByRole("textbox", { name: "Note" }), "words")
  await waitFor(() => expect(program.notes[0].text).toBe("\nwords"), SLOW)
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("")
  expect(rows()[0]).toHaveTextContent("words")
})

it("words copied out of a document stay words, though a picture of them came along", async () => {
  const { program } = setup([note("a1", "x", 5)])
  const field = await screen.findByRole("textbox", { name: "Note" })
  // Not held back: the browser writes the words in.
  expect(fireEvent.paste(field, clip([png()], "the words"))).toBe(true)
  expect(program.sent("/api/notes/pic")).toEqual([])
})

it("a picture dropped anywhere on the page goes to the end of the open note, and nothing asks him to pick a file", async () => {
  const { program } = setup([note("a1", "Words", 5)])
  await screen.findByRole("textbox", { name: "Note" })
  fireEvent.drop(screen.getByRole("heading", { level: 1 }), dropped(png()))
  expect(await screen.findByRole("img", { name: "Picture 1" })).toBeInTheDocument()
  fireEvent.drop(window, dropped(png()))
  expect(await screen.findByRole("img", { name: "Picture 2" })).toBeInTheDocument()
  await waitFor(() => expect(program.notes[0].text).toBe(`Words\n![](${pic(1)})\n![](${pic(2)})`), SLOW)
  expect(document.querySelector('input[type="file"]')).toBeNull()
  expect(screen.queryByText(/Add a picture/)).not.toBeInTheDocument()
})

it("says in the program's words why a file was not taken, and leaves the note as it is", async () => {
  const { program } = setup([note("a1", "Words", 5)])
  await screen.findByRole("textbox", { name: "Note" })
  program.refuse = "That is not a picture a note takes: PNG, JPEG, GIF or WebP."
  fireEvent.drop(window, dropped(new File(["x"], "a.txt", { type: "text/plain" })))
  expect(await screen.findByRole("alert")).toHaveTextContent("That is not a picture a note takes: PNG, JPEG, GIF or WebP.")
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Words")
  // A picture over the size a note takes is not even sent.
  const big = png()
  Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 })
  fireEvent.drop(window, dropped(big))
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("A picture can be up to 10 MB."))
  expect(program.sent("/api/notes/pic")).toHaveLength(1)
})

it("a picture is taken out of the note, and Undo puts it back", async () => {
  const { program, user } = setup([note("a1", `One\n![](${pic(1)})\ntwo`, 5)])
  program.pics[pic(1)] = { type: "image/png", data: "AAAA" }
  expect(await screen.findByRole("img", { name: "Picture 1" })).toHaveAttribute("src", "data:image/png;base64,AAAA")
  await user.click(screen.getByRole("button", { name: "Remove picture 1" }))
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("One")
  expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue("two")
  expect(screen.queryByRole("img")).not.toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Undo" }))
  expect(await screen.findByRole("img", { name: "Picture 1" })).toBeInTheDocument()
  await waitFor(() => expect(program.notes[0].text).toBe(`One\n![](${pic(1)})\ntwo`), SLOW)
})

it("shows a picture in full size on a press, and says so when it is not on this computer", async () => {
  const { program, user } = setup([note("a1", `![](${pic(1)})\n![](${pic(2)})`, 5)])
  program.pics[pic(1)] = { type: "image/png", data: "AAAA" }
  const whole = await screen.findByRole("button", { name: "Picture 1 in full size" })
  expect(whole).toHaveAttribute("aria-pressed", "false")
  await user.click(whole)
  expect(whole).toHaveAttribute("aria-pressed", "true")
  expect(await screen.findByText("This picture is not on this computer.")).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Remove picture 2" })).toBeInTheDocument()
})

it("a deleted note is set aside by the program, and Undo brings it back", async () => {
  const { program, user } = setup([note("a1", "Older", 60), note("b2", "Newer", 5)])
  await user.click(await screen.findByRole("button", { name: "Delete this note" }))
  await waitFor(() => expect(program.deleted.map((n) => n.id)).toEqual(["b2"]))
  // The next one is open.
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Older"))
  expect(rows()).toHaveLength(1)
  await user.click(await screen.findByRole("button", { name: "Undo" }))
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Newer"))
  expect(program.deleted).toEqual([])
})

it("a delete right after the last letter still sets aside every word", async () => {
  const { program, user } = setup([note("a1", "Kept", 5)])
  await user.type(await screen.findByRole("textbox", { name: "Title" }), " whole")
  await user.click(screen.getByRole("button", { name: "Delete this note" }))
  await waitFor(() => expect(program.deleted.map((n) => n.text)).toEqual(["Kept whole"]))
  expect(await screen.findByText("Nothing is written down yet.")).toBeInTheDocument()
})

it("says when a note was not saved, keeps the words on the page, and sends them again by itself", async () => {
  const { program, user } = setup([note("a1", "Kept", 5)])
  const field = await screen.findByRole("textbox", { name: "Title" })
  program.down = true
  await user.type(field, " more")
  expect(await screen.findByRole("alert", {}, SLOW)).toHaveTextContent(
    "CYBERFOCUS on this computer does not answer. Not saved yet: what you wrote stays on this page and is sent again every few seconds."
  )
  expect(field).toHaveValue("Kept more")
  program.down = false
  await waitFor(() => expect(program.notes[0].text).toBe("Kept more"), { timeout: 6000 })
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())
}, 12_000)

it("an update does not load the page anew over words the program has not confirmed", async () => {
  const { program, reloads, user } = setup([note("a1", "Kept", 5)], { build: "aaaaaaaaaaaa" })
  const field = await screen.findByRole("textbox", { name: "Title" })
  await waitFor(() => expect(program.calls.some((c) => c.path === "/api/now")).toBe(true))
  // The newer copy answers what holds now, and does not take the note yet.
  program.status = { ...program.status, build: "bbbbbbbbbbbb" }
  program.refuse = "The note could not be saved. What you wrote is still on this page."
  await user.type(field, " more")
  await screen.findByRole("alert", {}, SLOW)
  document.dispatchEvent(new Event("visibilitychange"))
  await waitFor(() => expect(program.calls.filter((c) => c.path === "/api/now").length).toBeGreaterThan(1))
  expect(reloads).toHaveLength(0)
  // Once the words are kept, the new panel is loaded.
  await waitFor(() => expect(reloads).toHaveLength(1), { timeout: 6000 })
  expect(program.notes[0].text).toBe("Kept more")
}, 12_000)

it("goes on keeping what he writes after a note was deleted", async () => {
  const { program, user } = setup([note("a1", "Older note", 60), note("b2", "Offer first", 5)])
  await screen.findByRole("textbox", { name: "Title" })
  await user.click(screen.getByRole("button", { name: "Delete this note" }))
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Older note"))
  await user.type(screen.getByRole("textbox", { name: "Title" }), " kept")
  await waitFor(() => expect(program.notes[0].text).toBe("Older note kept"), SLOW)
})

it("goes on keeping a note after a letter landed while a save was on its way", async () => {
  const { program, user } = setup([note("a1", "Kept", 5)])
  const field = await screen.findByRole("textbox", { name: "Title" })
  program.wait = 200
  await user.type(field, " a")
  await waitFor(() => expect(program.sent("/api/notes")).toHaveLength(1), SLOW)
  await user.type(field, "b")
  await waitFor(() => expect(program.notes[0].text).toBe("Kept ab"), SLOW)
  // The moment that letter set for itself passes with nothing left to send.
  await new Promise((done) => setTimeout(done, 700))
  await user.type(field, "c")
  await waitFor(() => expect(program.notes[0].text).toBe("Kept abc"), SLOW)
}, 10_000)

it("does not delete a note whose last words the program has not taken", async () => {
  const { program, user } = setup([note("a1", "Kept", 5)])
  const field = await screen.findByRole("textbox", { name: "Title" })
  program.refuse = "The disk is full."
  await user.type(field, " whole")
  await user.click(screen.getByRole("button", { name: "Delete this note" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full. Not saved yet")
  expect(program.deleted).toEqual([])
  expect(field).toHaveValue("Kept whole")
  // Sent again by itself, the words arrive, and then the note is deleted whole.
  await waitFor(() => expect(program.notes[0].text).toBe("Kept whole"), { timeout: 6000 })
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())
  await user.click(screen.getByRole("button", { name: "Delete this note" }))
  await waitFor(() => expect(program.deleted.map((n) => n.text)).toEqual(["Kept whole"]))
}, 12_000)

it("a note the program does not take holds back no other", async () => {
  // Longer than a note holds: a file changed by hand, say.
  const { program, user } = setup([note("a1", "Older note", 60), note("b2", "x".repeat(200_002), 5)])
  await user.type(await screen.findByRole("textbox", { name: "Title" }), "{Backspace}")
  await user.click(screen.getByRole("button", { name: /Older note/ }))
  await user.type(screen.getByRole("textbox", { name: "Title" }), " kept")
  await waitFor(() => expect(program.notes.find((n) => n.id === "a1")?.text).toBe("Older note kept"), SLOW)
  expect(await screen.findByRole("alert")).toHaveTextContent("A note holds about 200,000 letters. Put the rest in a second note. Not saved yet")
  expect(program.notes.find((n) => n.id === "b2")?.text).toHaveLength(200_002)
  // Shortened to what a note holds, it is kept too.
  await user.click(screen.getByRole("button", { name: /^xxx/ }))
  await user.type(screen.getByRole("textbox", { name: "Title" }), "{Backspace}")
  await waitFor(() => expect(program.notes.find((n) => n.id === "b2")?.text).toHaveLength(200_000), { timeout: 6000 })
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())
}, 15_000)

it("a full note takes no more, and says so without asking the program", async () => {
  const { program, user } = setup([note("a1", "x".repeat(200_000), 5)])
  const field = await screen.findByRole("textbox", { name: "Title" })
  await user.type(field, "y")
  expect(await screen.findByRole("alert")).toHaveTextContent(/^A note holds about 200,000 letters\. Put the rest in a second note\.$/)
  expect(field).toHaveValue("x".repeat(200_000))
  await new Promise((done) => setTimeout(done, 700))
  expect(program.sent("/api/notes")).toEqual([])
})

it("a window on its way out sends every waiting note at once, also behind a save that is on its way", async () => {
  const { program, user } = setup([note("a1", "Older note", 60), note("b2", "Offer first", 5)])
  const field = await screen.findByRole("textbox", { name: "Title" })
  program.wait = 500
  await user.type(field, " one")
  await waitFor(() => expect(program.sent("/api/notes")).toHaveLength(1), SLOW)
  // Written behind the save that is on its way, and in a second note.
  await user.type(field, " two")
  await user.click(screen.getByRole("button", { name: /Older note/ }))
  await user.type(screen.getByRole("textbox", { name: "Title" }), " x")
  window.dispatchEvent(new Event("pagehide"))
  expect(program.calls.filter((c) => c.leaving).map((c) => c.body)).toEqual([
    { id: "b2", text: "Offer first one two" },
    { id: "a1", text: "Older note x" },
  ])
  // Where the window stays after all, both notes end with their newest words.
  await waitFor(() => expect(program.notes.map((n) => n.text).sort()).toEqual(["Offer first one two", "Older note x"]), SLOW)
}, 10_000)

it("L puts the caret at the end of the open note", async () => {
  const { user } = setup([note("a1", "One\ntwo", 5)])
  const field = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Note" })
  await user.keyboard("l")
  expect(field).toHaveFocus()
  expect(field.selectionStart).toBe(3)
  expect(field).toHaveValue("two")
})

it("says in an empty note how a picture gets in, and how many files it could not read", async () => {
  setup([note("a1", "", 5)], {}, 2)
  expect(await screen.findByRole("textbox", { name: "Note" })).toHaveAttribute("placeholder", "Write here. A picture is pasted or dropped in.")
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveAttribute("placeholder", "Title")
  expect(screen.queryByText(/A piece of the screen/)).not.toBeInTheDocument()
  expect(screen.getByText("2 files in the notes folder could not be read. Nothing there was changed.")).toBeInTheDocument()
})

it("has no notebook where no program serves the page", () => {
  window.location.hash = "#notes"
  render(<App storage={memoryStorage()} clock={() => start} ask={null} />)
  expect(screen.getByText("This page is not served by the CYBERFOCUS app, so there is no notebook here.")).toBeInTheDocument()
})
