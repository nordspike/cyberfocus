import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { expect, it, vi } from "vitest"

import { App } from "@/App"
import { Ritual } from "@/block/Ritual"
import type { Music } from "@/music/useMusic"
import { MIN } from "@/lib/time"
import { KEY } from "@/state/persist"
import { fresh } from "@/state/reduce"
import type { BlockRecord } from "@/state/types"
import { fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"

const start = new Date(2026, 11, 9, 10).getTime()
const STEP = "Write the three price lines"
const HOME = "http://127.0.0.1:47800"
const done = (day: string, min: number): BlockRecord => ({ day, started: 0, min, steps: 1, breaks: 0, end: "clear and quiet" })

function setup(blocks: BlockRecord[] = [], over: { program?: ReturnType<typeof fakeProgram>; sound?: string } = {}) {
  const time = { now: start }
  const storage = memoryStorage({
    [KEY]: JSON.stringify({ ...fresh(start), blocks }),
    ...(over.sound && { "deep-focus.sound": over.sound }),
  })
  if (over.program) over.program.status.now = start
  const chime = vi.fn()
  const view = render(<App storage={storage} clock={() => time.now} ask={over.program?.ask ?? null} origin={HOME} chime={chime} />)
  return { time, storage, chime, user: userEvent.setup(), ...view }
}

const ritual = () => screen.getByRole("dialog", { name: "Start a block" })

it("shows the cue on Today, and B opens the ritual", async () => {
  const { user } = setup()
  expect(screen.getByText("After I sit down and open CYBERFOCUS, I start a block.")).toBeInTheDocument()
  expect(screen.queryByText(/Yesterday was missed/)).not.toBeInTheDocument()
  await user.keyboard("b")
  expect(within(ritual()).getByRole("textbox", { name: "I will" })).toHaveFocus()
})

it("Enter on Today opens the ritual, and three more presses of Enter start the block", async () => {
  const { user } = setup()
  await user.keyboard("{Enter}")
  const dialog = ritual()
  await user.type(within(dialog).getByRole("textbox", { name: "I will" }), STEP)
  expect(within(dialog).getByRole("spinbutton", { name: "for" })).toHaveValue(60)
  await user.keyboard("{Enter}")
  const first = within(dialog).getByRole("textbox", { name: "The first two minutes:" })
  expect(first).toHaveFocus()
  expect(first).not.toHaveValue("")
  await user.keyboard("{Enter}")
  expect(within(dialog).getByText("Phone out of reach?")).toBeInTheDocument()
  expect(within(dialog).getByRole("button", { name: /Start/ })).toHaveFocus()
  await user.keyboard("{Enter}")
  const block = await screen.findByRole("dialog", { name: "Block" })
  expect(within(block).getByText("0 of 60 min")).toBeInTheDocument()
  expect(await screen.findByRole("heading", { level: 1, name: STEP })).toBeInTheDocument()
})

it("Escape cancels the ritual at any step and starts nothing", async () => {
  const { user, storage } = setup()
  await user.keyboard("b")
  await user.type(within(ritual()).getByRole("textbox", { name: "I will" }), `${STEP}{Enter}`)
  await user.keyboard("{Escape}")
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Start a block" })).not.toBeInTheDocument())
  expect(screen.queryByRole("dialog", { name: "Block" })).not.toBeInTheDocument()
  expect(JSON.parse(storage.getItem(KEY)!).block).toBeNull()
})

it("after a missed day the cue says so, and the block offered is 25 minutes", async () => {
  const { user } = setup([done("2026-12-07", 60)])
  expect(screen.getByText("Yesterday was missed. Today's block can be 25 minutes.")).toBeInTheDocument()
  await user.keyboard("b")
  expect(within(ritual()).getByRole("spinbutton", { name: "for" })).toHaveValue(25)
})

it("checks the room: the phone by Y, the gate's word, and the listed apps that run, closed at a press", async () => {
  const program = fakeProgram({ os: "windows", gate: "written", rule: { v: 1, sites: ["youtube.com"], apps: ["Discord"], from: "", to: "" } })
  program.running = [
    { name: "Discord", label: "Discord", listed: false },
    { name: "chrome", label: "Google Chrome", listed: false },
  ]
  const { user } = setup([], { program })
  await screen.findByText("Nothing is closed now")
  await user.keyboard("b")
  await user.type(within(ritual()).getByRole("textbox", { name: "I will" }), `${STEP}{Enter}{Enter}`)
  const dialog = ritual()
  expect(within(dialog).getByText(/Sites: not proven in your browser yet\./)).toBeInTheDocument()
  expect(within(dialog).getByRole("link", { name: "Fix" })).toHaveAttribute("href", "#settings")
  expect(await within(dialog).findByText("Running now: Discord.")).toBeInTheDocument()
  await user.keyboard("y")
  expect(within(dialog).getByRole("button", { name: /Yes/ })).toHaveAttribute("aria-pressed", "true")
  await user.click(within(dialog).getByRole("button", { name: /Close these now/ }))
  await waitFor(() => expect(program.closedNow).toBe(1))
  expect(within(dialog).getByText(/Asked 1 to close\./)).toBeInTheDocument()
  // Proven: the line says so, with no Fix.
  program.status = { ...program.status, gate: "proven" }
  await act(async () => document.dispatchEvent(new Event("visibilitychange")))
  await waitFor(() => expect(within(dialog).getByText("Sites: closed in every browser.")).toBeInTheDocument())
  expect(within(dialog).queryByRole("link", { name: "Fix" })).not.toBeInTheDocument()
})

it("a finished block ends with a chime, a glow, the streak and a line to say out loud", async () => {
  const { user, chime, time } = setup([done("2026-12-08", 60)])
  await user.keyboard("b")
  await user.type(within(ritual()).getByRole("textbox", { name: "I will" }), `${STEP}{Enter}{Enter}{Enter}`)
  await screen.findByRole("dialog", { name: "Block" })
  act(() => {
    time.now += 30 * MIN
  })
  await user.keyboard("e")
  await user.keyboard("1")
  const reward = await screen.findByRole("dialog", { name: "Block done." })
  expect(chime).toHaveBeenCalledTimes(1)
  expect(chime).toHaveBeenCalledWith(0.6)
  expect(document.querySelector("[data-slot=glow]")).toBeInTheDocument()
  expect(within(reward).getByText("Blocks this week: 2 · Days in a row: 2")).toBeInTheDocument()
  expect(within(reward).getByText("Say it out loud: I did the hard thing. Block done.")).toBeInTheDocument()
  expect(within(reward).getByRole("button", { name: /Said it/ })).toHaveFocus()
  await user.keyboard("{Enter}")
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Block done." })).not.toBeInTheDocument())
})

it("a one-minute stop closes quietly: no chime, no reward, no streak; a block of 25 minutes has them", async () => {
  const { user, chime, time } = setup([done("2026-12-08", 60)])
  await user.keyboard("b")
  await user.type(within(ritual()).getByRole("textbox", { name: "I will" }), `${STEP}{Enter}{Enter}{Enter}`)
  await screen.findByRole("dialog", { name: "Block" })
  act(() => {
    time.now += MIN
  })
  await user.keyboard("e")
  await user.keyboard("1")
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Block" })).not.toBeInTheDocument())
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Block: 1 minute · 1 step written · no breaks · clear and quiet."))
  expect(screen.queryByRole("dialog", { name: "Block done." })).not.toBeInTheDocument()
  expect(document.querySelector("[data-slot=glow]")).not.toBeInTheDocument()
  expect(chime).not.toHaveBeenCalled()
  // The next one runs 25 minutes: the reward comes, and the one-minute stop is not in the streak.
  await user.keyboard("b")
  await user.type(within(ritual()).getByRole("textbox", { name: "I will" }), `${STEP}{Enter}{Enter}{Enter}`)
  await screen.findByRole("dialog", { name: "Block" })
  act(() => {
    time.now += 25 * MIN
  })
  await user.keyboard("e")
  await user.keyboard("1")
  const reward = await screen.findByRole("dialog", { name: "Block done." })
  expect(chime).toHaveBeenCalledTimes(1)
  expect(within(reward).getByText("Blocks this week: 2 · Days in a row: 2")).toBeInTheDocument()
})

it("no chime with the sound off, and no glow when less motion is asked for", async () => {
  const usual = window.matchMedia
  window.matchMedia = (query: string) => ({ ...usual(query), matches: query.includes("prefers-reduced-motion") }) as MediaQueryList
  try {
    const { user, chime, time } = setup([], { sound: JSON.stringify({ on: false, volume: 0.6 }) })
    await user.keyboard("b")
    await user.type(within(ritual()).getByRole("textbox", { name: "I will" }), `${STEP}{Enter}{Enter}{Enter}`)
    await screen.findByRole("dialog", { name: "Block" })
    act(() => {
      time.now += 30 * MIN
    })
    await user.keyboard("e")
    await user.keyboard("2")
    await screen.findByRole("dialog", { name: "Block done." })
    expect(chime).not.toHaveBeenCalled()
    expect(document.querySelector("[data-slot=glow]")).not.toBeInTheDocument()
  } finally {
    window.matchMedia = usual
  }
})

it("files the ritual as a yes and keeps what was written in it on this computer", async () => {
  const { user, storage, time } = setup()
  await user.keyboard("b")
  await user.type(within(ritual()).getByRole("textbox", { name: "I will" }), `${STEP}{Enter}`)
  const first = within(ritual()).getByRole("textbox", { name: "The first two minutes:" })
  await user.clear(first)
  await user.type(first, "Open the sheet{Enter}{Enter}")
  await screen.findByRole("dialog", { name: "Block" })
  act(() => {
    time.now += 30 * MIN
  })
  await user.keyboard("e")
  await user.keyboard("1")
  await screen.findByRole("dialog", { name: "Block done." })
  const saved = JSON.parse(storage.getItem(KEY)!)
  expect(saved.blocks.at(-1)).toMatchObject({ ritual: true, end: "clear and quiet" })
  expect(JSON.stringify(saved.blocks)).not.toContain("Open the sheet")
})

/** The ritual alone, with music that only notes what it is asked. */
function withMusic(playing = false) {
  const music = { can: true, at: null, src: null, turn: 0, playing, on: null, trouble: null, loaded: vi.fn(), play: vi.fn(), toggle: vi.fn(), next: vi.fn(), hush: vi.fn(), back: vi.fn(), stop: vi.fn() } satisfies Music
  const onStart = vi.fn(() => true)
  function Host() {
    const [open, setOpen] = useState(true)
    return <Ritual open={open} first={STEP} len={60} status={null} ask={null} extension={null} own={false} music={music} keys onStart={onStart} onClose={() => setOpen(false)} />
  }
  render(<Host />)
  return { music, onStart, user: userEvent.setup() }
}

it("leaving at the first two minutes or the room stops the music the intention started", async () => {
  for (const presses of ["{Enter}{Escape}", "{Enter}{Enter}{Escape}"]) {
    const { music, user } = withMusic()
    await user.click(screen.getByRole("textbox", { name: "I will" }))
    await user.keyboard(presses)
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Start a block" })).not.toBeInTheDocument())
    expect(music.toggle).toHaveBeenCalledTimes(1)
    expect(music.stop).toHaveBeenCalledTimes(1)
    cleanup()
  }
})

it("Back and Not now stop it too, and a started block or music already on is left playing", async () => {
  const left = withMusic()
  await left.user.click(screen.getByRole("textbox", { name: "I will" }))
  await left.user.keyboard("{Enter}")
  await left.user.click(screen.getByRole("button", { name: "Back" }))
  await left.user.click(screen.getByRole("button", { name: "Not now" }))
  await waitFor(() => expect(left.music.stop).toHaveBeenCalledTimes(1))
  cleanup()
  const started = withMusic()
  await started.user.click(screen.getByRole("textbox", { name: "I will" }))
  await started.user.keyboard("{Enter}{Enter}{Enter}")
  expect(started.onStart).toHaveBeenCalledTimes(1)
  expect(started.music.stop).not.toHaveBeenCalled()
  cleanup()
  const already = withMusic(true)
  await already.user.click(screen.getByRole("textbox", { name: "I will" }))
  await already.user.keyboard("{Enter}{Escape}")
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Start a block" })).not.toBeInTheDocument())
  expect(already.music.toggle).not.toHaveBeenCalled()
  expect(already.music.stop).not.toHaveBeenCalled()
})
