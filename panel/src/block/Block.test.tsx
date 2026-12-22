import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { UserEvent } from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { App } from "@/App"
import { MIN } from "@/lib/time"
import { KEY } from "@/state/persist"
import { fresh, reduce } from "@/state/reduce"
import { memoryStorage } from "@/test/storage"

const start = new Date(2026, 11, 7, 10).getTime()
const STEP = "Write the three price lines"
const WRITE = "Drifted: one slow breath, then the same words. Flat: one notch smaller."

function setup(storage: Storage = memoryStorage(), at = start) {
  const time = { now: at }
  const view = render(<App storage={storage} clock={() => time.now} />)
  /** Moves the clock and lets the panel notice, the way a tab does when it comes back into view. */
  const pass = (minutes: number) =>
    act(() => {
      time.now += minutes * MIN
      document.dispatchEvent(new Event("visibilitychange"))
    })
  return { time, storage, pass, user: userEvent.setup(), ...view }
}

async function begin(user: UserEvent, step = STEP) {
  await user.click(screen.getByRole("button", { name: "Start a block" }))
  await user.type(screen.getByRole("textbox", { name: "I will" }), `${step}{Enter}{Enter}{Enter}`)
  const block = await screen.findByRole("dialog", { name: "Block" })
  await heading(step)
  return block
}

const heading = (name: string) => screen.findByRole("heading", { level: 1, name })
// After an end word the reward is on top, so the notice under it is looked for there too.
const notice = (text: string) => waitFor(() => expect(screen.getByRole("status", { hidden: true })).toHaveTextContent(text))

it("runs a block to its end word", async () => {
  const { user } = setup()
  const block = await begin(user)
  expect(await heading(STEP)).toHaveFocus()
  expect(within(block).getByText("0 of 60 min")).toBeInTheDocument()
  expect(
    within(block).getByText("The first 20 to 30 minutes are the hard part. They pass if you stay.")
  ).toBeInTheDocument()
  await user.keyboard("e")
  expect(await heading("How is your head?")).toHaveFocus()
  expect(screen.getByText("0 minutes on it")).toBeInTheDocument()
  expect(
    screen.getByText("Tired but clear: the block went deep. Wired: it stayed shallow.")
  ).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Clear and quiet" }))
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Block" })).not.toBeInTheDocument())
  expect(screen.getByText("Today: 0 min, clear and quiet")).toBeInTheDocument()
  // Under 25 minutes it closes quietly, in one plain line: no reward to say out loud.
  await notice("Block: 0 minutes · 1 step written · no breaks · clear and quiet.")
  expect(screen.queryByRole("button", { name: /Said it/ })).not.toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole("button", { name: "Start a block" })).toHaveFocus())
})

it("R, B and E type into the new step", async () => {
  const { user } = setup()
  await begin(user)
  await user.keyboard("r")
  const field = await screen.findByRole("textbox", { name: WRITE })
  expect(field).toHaveFocus()
  expect(field).toHaveValue("")
  expect(field).toHaveAttribute("placeholder", STEP)
  await user.keyboard("Be brief")
  expect(field).toHaveValue("Be brief")
  expect(screen.getAllByRole("textbox")).toHaveLength(1)
  expect(await heading("Write the step again")).toBeInTheDocument()
})

it("counts a rewrite as a step", async () => {
  const { user } = setup()
  await begin(user)
  await user.keyboard("r")
  await user.type(await screen.findByRole("textbox", { name: WRITE }), "Write the first price line")
  await user.click(screen.getByRole("button", { name: "Back to it" }))
  expect(await heading("Write the first price line")).toHaveFocus()
  await user.keyboard("e")
  await user.click(await screen.findByRole("button", { name: "Wired" }))
  await notice("Block: 0 minutes · 2 steps written · no breaks · wired.")
})

it("keeps the step and the count when nothing is written", async () => {
  const { user } = setup()
  await begin(user)
  await user.click(screen.getByRole("button", { name: "Write the step again" }))
  await user.type(await screen.findByRole("textbox", { name: WRITE }), "{Enter}")
  expect(await heading(STEP)).toHaveFocus()
  await user.keyboard("e")
  await user.click(await screen.findByRole("button", { name: "Wired" }))
  await notice("Block: 0 minutes · 1 step written · no breaks · wired.")
})

it("asks for one more at 60 minutes and adds 15", async () => {
  const { user, pass } = setup()
  await begin(user)
  pass(60)
  expect(await heading("60 minutes. Just one more?")).toBeInTheDocument()
  const field = screen.getByRole("textbox", { name: "One more step, a small one. It adds 15 minutes." })
  expect(field).toHaveFocus()
  await user.type(field, "Check the three numbers")
  await user.click(screen.getByRole("button", { name: "One more" }))
  expect(await heading("Check the three numbers")).toHaveFocus()
  expect(screen.getByText("60 of 75 min")).toBeInTheDocument()
})

it("ends from the question at the full length, and comes back to the question when not done", async () => {
  const { user, pass } = setup()
  await begin(user)
  pass(75)
  await heading("60 minutes. Just one more?")
  await user.click(screen.getByRole("button", { name: "End the block" }))
  expect(await heading("How is your head?")).toHaveFocus()
  expect(screen.getByText("60 minutes on it")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Not done yet" }))
  expect(await heading("60 minutes. Just one more?")).toBeInTheDocument()
})

it("a break counts down, takes 2 minutes, and waits", async () => {
  const { user, pass } = setup()
  await begin(user)
  await user.keyboard("b")
  expect(await heading("5:00")).toHaveFocus()
  expect(screen.getByText("In for 4, out for 6. Eyes on the ring or closed. No phone, no messages.")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "2 minutes" }))
  expect(await heading("2:00")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "10 minutes" }))
  expect(await heading("10:00")).toBeInTheDocument()
  pass(11)
  expect(await heading("Back to the step")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Back to the step" }))
  expect(await heading(STEP)).toHaveFocus()
  expect(screen.getByText("11 of 60 min")).toBeInTheDocument()
  await user.keyboard("e")
  await user.click(await screen.findByRole("button", { name: "Clear and quiet" }))
  await notice("Block: 11 minutes · 1 step written · 1 break · clear and quiet.")
})

/** What the ring says: the word and the count under it. */
const breath = () => document.querySelector('[data-slot="breath"]')?.textContent
const button = (name: string) => screen.getByRole("button", { name })

/** A stand-in for the browser's full screen, which jsdom does not have. While `refuses` is set it says no, as a browser does without a press. */
function wholeScreen(refuses = false) {
  let el: Element | null = null
  const changed = () => document.dispatchEvent(new Event("fullscreenchange"))
  const it = {
    refuses,
    ask: vi.fn(() => {
      if (it.refuses) return Promise.reject(new TypeError("Not allowed"))
      el = document.documentElement
      changed()
      return Promise.resolve()
    }),
    exit: vi.fn(() => {
      el = null
      changed()
      return Promise.resolve()
    }),
  }
  Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, value: it.ask })
  Object.defineProperty(document, "exitFullscreen", { configurable: true, value: it.exit })
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => el })
  return it
}
afterEach(() => {
  Reflect.deleteProperty(document.documentElement, "requestFullscreen")
  Reflect.deleteProperty(document, "exitFullscreen")
  Reflect.deleteProperty(document, "fullscreenElement")
})

it("the break takes the whole screen as it starts and gives it back as it ends", async () => {
  const whole = wholeScreen()
  const { user } = setup()
  await begin(user)
  expect(whole.ask).not.toHaveBeenCalled()
  await user.keyboard("b")
  await heading("5:00")
  expect(whole.ask).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole("button", { name: "Full screen" })).toBeNull()
  await user.click(button("Back to the step"))
  await heading(STEP)
  expect(whole.exit).toHaveBeenCalledTimes(1)
})

it("where the browser refuses the whole screen, a button and F ask again, and F gives it back", async () => {
  const whole = wholeScreen(true)
  const { user } = setup()
  await begin(user)
  await user.keyboard("b")
  await heading("5:00")
  expect(whole.ask).toHaveBeenCalledTimes(1)
  whole.refuses = false
  await user.click(await screen.findByRole("button", { name: "Full screen" }))
  expect(whole.ask).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(screen.queryByRole("button", { name: "Full screen" })).toBeNull())
  await user.keyboard("f")
  expect(whole.exit).toHaveBeenCalledTimes(1)
  expect(await screen.findByRole("button", { name: "Full screen" })).toBeInTheDocument()
  await user.keyboard("f")
  expect(whole.ask).toHaveBeenCalledTimes(3)
})

it("offers no full screen where the browser has none", async () => {
  const { user } = setup()
  await begin(user)
  await user.keyboard("b")
  await heading("5:00")
  expect(screen.queryByRole("button", { name: "Full screen" })).toBeNull()
  await user.keyboard("f")
  expect(await heading("5:00")).toBeInTheDocument()
})

it("the break breathes slowly unless he picks another rest: in for 4, out for 6", async () => {
  const { user, pass } = setup()
  await begin(user)
  await user.keyboard("b")
  await heading("5:00")
  expect(button("Breathe")).toHaveAttribute("aria-pressed", "true")
  expect(button("Rounds")).toHaveAttribute("aria-pressed", "false")
  expect(breath()).toBe("In4")
  pass(4 / 60)
  await waitFor(() => expect(breath()).toBe("Out6"))
  pass(6 / 60)
  await waitFor(() => expect(breath()).toBe("In4"))
})

it("rounds: thirty breaths and a hold, with the care they need in words, and kept for the next break", async () => {
  const { user, pass, storage } = setup()
  await begin(user)
  await user.keyboard("b")
  await heading("5:00")
  pass(1)
  await heading("4:00")
  await user.click(button("Rounds"))
  expect(await heading("5:00")).toBeInTheDocument()
  expect(button("Rounds")).toHaveAttribute("aria-pressed", "true")
  expect(breath()).toBe("In1 of 30")
  expect(screen.getByText("Round 1 of 1: thirty full breaths, at a steady pace.")).toBeInTheDocument()
  expect(
    screen.getByText(
      "Sitting or lying down, never in water or at the wheel. Dizzy: stop and breathe as usual. Not with heart trouble, high blood pressure, epilepsy or pregnancy."
    )
  ).toBeInTheDocument()
  pass(2)
  await waitFor(() => expect(breath()).toBe("Hold60"))
  expect(screen.getByText("Round 1 of 1: lungs empty. Breathe in sooner if you need to.")).toBeInTheDocument()
  expect(JSON.parse(storage.getItem(KEY)!).rest).toBe("rounds")
  await user.click(button("Back to the step"))
  await heading(STEP)
  await user.keyboard("b")
  await heading("5:00")
  expect(button("Rounds")).toHaveAttribute("aria-pressed", "true")
  expect(breath()).toBe("In1 of 30")
})

it("a break set to another length starts the rest over, and ten minutes hold three rounds", async () => {
  const { user, pass } = setup()
  await begin(user)
  await user.keyboard("b")
  await user.click(await screen.findByRole("button", { name: "Rounds" }))
  pass(1)
  await waitFor(() => expect(breath()).toBe("In16 of 30"))
  await user.click(button("10 minutes"))
  expect(await heading("10:00")).toBeInTheDocument()
  expect(breath()).toBe("In1 of 30")
  expect(screen.getByText("Round 1 of 3: thirty full breaths, at a steady pace.")).toBeInTheDocument()
  await user.click(button("2 minutes"))
  expect(await screen.findByText("Too short for a round: slow breaths.")).toBeInTheDocument()
  expect(breath()).toBe("In4")
})

it("Escape goes back from a break, from writing and from the end, and never ends a block", async () => {
  const { user, pass } = setup()
  await begin(user)
  for (const [key, arrived] of [
    ["b", "5:00"],
    ["r", "Write the step again"],
    ["e", "How is your head?"],
  ]) {
    await user.keyboard(key)
    await heading(arrived)
    await user.keyboard("{Escape}")
    expect(await heading(STEP)).toHaveFocus()
  }
  await user.keyboard("{Escape}")
  expect(screen.getByRole("dialog", { name: "Block" })).toBeInTheDocument()
  pass(60)
  await heading("60 minutes. Just one more?")
  await user.keyboard("{Escape}")
  expect(screen.getByRole("heading", { level: 1, name: "60 minutes. Just one more?" })).toBeInTheDocument()
})

it("a reload in the middle of a block resumes it", async () => {
  const first = setup()
  await begin(first.user)
  first.unmount()
  // The screen that just went hands the focus on a moment later. A real reload has no such moment.
  await act(() => new Promise<void>((done) => setTimeout(done, 0)))
  setup(first.storage, start + 20 * MIN)
  expect(await heading(STEP)).toHaveFocus()
  expect(screen.getByText("20 of 60 min")).toBeInTheDocument()
})

it("switches the hint at 30 minutes", async () => {
  const { user, pass } = setup()
  await begin(user)
  pass(30)
  expect(
    await screen.findByText("Flat is a dip: write the step smaller. Heavy and slow is tiredness: take the break.")
  ).toBeInTheDocument()
  expect(screen.getByText("30 of 60 min")).toBeInTheDocument()
})

it("files a block that was left open while the page slept, and says so", async () => {
  const { user, pass } = setup()
  await begin(user)
  pass(121)
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Block" })).not.toBeInTheDocument())
  expect(screen.getByText("Today: 60 min, left open")).toBeInTheDocument()
  await notice("Block: 60 minutes · 1 step written · no breaks · left open.")
})

it("leaves R, B and E alone when the single keys are off", async () => {
  const { user } = setup()
  await user.click(screen.getByRole("button", { name: "Keys" }))
  await user.click(screen.getByRole("checkbox", { name: "Single keys" }))
  await user.click(screen.getByRole("button", { name: "Close" }))
  await begin(user)
  await user.keyboard("rbe")
  expect(screen.getByRole("heading", { level: 1, name: STEP })).toBeInTheDocument()
  expect(within(screen.getByRole("button", { name: "End" })).queryByText("E")).not.toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "End" }))
  expect(await heading("How is your head?")).toBeInTheDocument()
})

it("opens Start a block from the hash #block", () => {
  window.location.hash = "#block"
  setup()
  expect(screen.getByRole("dialog", { name: "Start a block" })).toBeInTheDocument()
})

it("opens Start a block when the hash turns to #block later", async () => {
  setup()
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  act(() => {
    window.location.hash = "#block"
  })
  expect(await screen.findByRole("dialog", { name: "Start a block" })).toBeInTheDocument()
})

it("keeps the block on screen when the page arrives with #block in the middle of one", async () => {
  const first = setup()
  await begin(first.user)
  first.unmount()
  window.location.hash = "#block"
  setup(first.storage)
  expect(await heading(STEP)).toBeInTheDocument()
  expect(screen.queryByRole("dialog", { name: "Start a block" })).not.toBeInTheDocument()
})

it("puts the clock in the tab title", async () => {
  const { user, pass } = setup()
  expect(document.title).toBe("Today · CyberFocus")
  await begin(user)
  expect(document.title).toBe(`0 min · ${STEP} · CyberFocus`)
  await user.keyboard("b")
  await heading("5:00")
  expect(document.title).toBe("Break 5:00 · CyberFocus")
  pass(5)
  await heading("Back to the step")
  expect(document.title).toBe("Back to the step · CyberFocus")
  await user.keyboard("{Escape}")
  await heading(STEP)
  expect(document.title).toBe(`5 min · ${STEP} · CyberFocus`)
  await user.keyboard("e")
  await user.click(await screen.findByRole("button", { name: "Wired" }))
  await waitFor(() => expect(document.title).toBe("Today · CyberFocus"))
})

it("stops the clock at End while the question waits", async () => {
  const { user, pass } = setup()
  await begin(user)
  pass(10)
  await user.keyboard("e")
  expect(await screen.findByText("10 minutes on it")).toBeInTheDocument()
  pass(25)
  expect(screen.getByText("10 minutes on it")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Wired" }))
  await notice("Block: 10 minutes · 1 step written · no breaks · wired.")
})

it("files a block left open overnight when the panel is opened again, and says so", async () => {
  const yesterday = start - 24 * 60 * MIN
  const saved = reduce(fresh(yesterday), { t: "block/start", goal: STEP }, yesterday)
  setup(memoryStorage({ [KEY]: JSON.stringify(saved) }))
  await notice("Block: 60 minutes · 1 step written · no breaks · left open.")
  expect(screen.queryByRole("dialog", { name: "Block" })).not.toBeInTheDocument()
})

it("leaves Cmd, Ctrl and Alt with R, B and E to the browser, and ignores a held key", async () => {
  const { user, storage } = setup()
  const block = await begin(user)
  await user.keyboard("{Meta>}r{/Meta}{Control>}b{/Control}{Alt>}e{/Alt}")
  fireEvent.keyDown(await heading(STEP), { key: "b", repeat: true })
  expect(within(block).getByText("0 of 60 min")).toBeInTheDocument()
  expect(JSON.parse(storage.getItem(KEY)!).block).toMatchObject({ view: "work", breaks: 0 })
})

it("answers the end question with 1 or 2, and shows the keys on the words", async () => {
  for (const [key, word] of [
    ["1", "clear and quiet"],
    ["2", "wired"],
  ]) {
    const { user, unmount } = setup()
    await begin(user)
    await user.keyboard("12")
    expect(screen.getByRole("heading", { level: 1, name: STEP })).toBeInTheDocument()
    await user.keyboard("e")
    await heading("How is your head?")
    expect(within(screen.getByRole("button", { name: "Clear and quiet" })).getByText("1")).toBeInTheDocument()
    expect(within(screen.getByRole("button", { name: "Wired" })).getByText("2")).toBeInTheDocument()
    expect(within(screen.getByRole("button", { name: "Not done yet" })).getByText(/^esc$/i)).toBeInTheDocument()
    await user.keyboard(key)
    await notice(`Block: 0 minutes · 1 step written · no breaks · ${word}.`)
    unmount()
  }
})

it("leaves 1 and 2 alone at the end question when the single keys are off, with Cmd held, and for a held key", async () => {
  const { user, storage } = setup()
  await begin(user)
  await user.keyboard("e")
  const question = await heading("How is your head?")
  await user.keyboard("{Meta>}1{/Meta}{Control>}2{/Control}")
  fireEvent.keyDown(question, { key: "1", repeat: true })
  expect(JSON.parse(storage.getItem(KEY)!).block).toMatchObject({ view: "end" })
  await user.keyboard("{Escape}")
  await heading(STEP)
  await user.keyboard("{Escape}")
  cleanup()

  const off = setup()
  await off.user.click(screen.getByRole("button", { name: "Keys" }))
  await off.user.click(screen.getByRole("checkbox", { name: "Single keys" }))
  await off.user.click(screen.getByRole("button", { name: "Close" }))
  await begin(off.user)
  await off.user.click(screen.getByRole("button", { name: "End" }))
  await heading("How is your head?")
  await off.user.keyboard("12")
  expect(JSON.parse(off.storage.getItem(KEY)!).block).toMatchObject({ view: "end" })
  expect(within(screen.getByRole("button", { name: "Clear and quiet" })).queryByText("1")).not.toBeInTheDocument()
})

it("shows Escape on the way back from a break", async () => {
  const { user } = setup()
  await begin(user)
  await user.keyboard("b")
  await heading("5:00")
  expect(within(screen.getByRole("button", { name: "Back to the step" })).getByText(/^esc$/i)).toBeInTheDocument()
})

it("says in the tab title that the 60 minute question waits", async () => {
  const { user, pass } = setup()
  await begin(user)
  pass(60)
  await heading("60 minutes. Just one more?")
  expect(document.title).toBe(`60 min: one more? · ${STEP} · CyberFocus`)
})
