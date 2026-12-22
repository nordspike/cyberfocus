import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { App } from "@/App"
import { soft } from "@/lib/motion"
import { MIN } from "@/lib/time"
import { NowPlaying, PlayBar } from "@/music/Music"
import type { Music } from "@/music/useMusic"
import { fakeProgram } from "@/test/program"
import { memoryStorage } from "@/test/storage"

import css from "./motion.css?raw"

const start = new Date(2026, 11, 7, 10).getTime()
const STEP = "Write the three price lines"

afterEach(() => vi.restoreAllMocks())

/** The bodies of the file's rules, each with its selector. Keyframes come back whole, under their name. */
function rules(text: string): { sel: string; body: string }[] {
  const out: { sel: string; body: string }[] = []
  const flat = text.replace(/\/\*[\s\S]*?\*\//g, "")
  let i = 0
  const walk = (end: number, outer: string) => {
    while (i < end) {
      const open = flat.indexOf("{", i)
      if (open < 0 || open >= end) return
      const sel = flat.slice(i, open).trim()
      let depth = 1
      let j = open + 1
      for (; depth && j < flat.length; j++) depth += flat[j] === "{" ? 1 : flat[j] === "}" ? -1 : 0
      const body = flat.slice(open + 1, j - 1)
      if (sel.startsWith("@media") || sel.startsWith("@layer")) {
        i = open + 1
        walk(j - 1, sel)
      } else out.push({ sel: outer ? `${outer} ${sel}` : sel, body })
      i = j
    }
  }
  walk(flat.length, "")
  return out
}

it("moves transform and opacity only, and every rule that moves hangs on data-motion", () => {
  const all = rules(css)
  const frames = all.filter((r) => r.sel.startsWith("@keyframes"))
  expect(frames.length).toBeGreaterThan(0)
  for (const f of frames) {
    const props = [...f.body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1])
    expect(props.every((p) => p === "opacity" || p === "transform"), f.sel).toBe(true)
  }
  const names = new Set(frames.map((f) => f.sel.split(/\s+/)[1]))
  for (const r of all.filter((r) => !r.sel.startsWith("@keyframes"))) {
    for (const [, prop, value] of r.body.matchAll(/(animation|transition)(?:-[a-z]+)?\s*:\s*([^;]+)/g)) {
      expect(r.sel, `${prop} outside [data-motion]`).toContain("[data-motion")
      if (prop === "transition" && !/^none/.test(value) && !/^\d/.test(value)) {
        for (const part of value.split(",")) expect(["opacity", "transform"], r.sel).toContain(part.trim().split(/\s+/)[0])
      }
      if (prop === "animation" && !/^none/.test(value) && !/^\d/.test(value)) expect(names.has(value.trim().split(/\s+/)[0]), r.sel).toBe(true)
    }
  }
})

it("stills all of it where less motion is asked for", () => {
  const still = rules(css).filter((r) => r.sel.startsWith("@media (prefers-reduced-motion: reduce)"))
  const all = still.find((r) => r.sel.includes("[data-motion]::after"))
  expect(all?.body).toMatch(/animation:\s*none\s*!important/)
  expect(all?.body).toMatch(/transition:\s*none\s*!important/)
  expect(all?.sel).toContain("[data-motion] *")
})

it("gives the lists' movement no time where less motion is asked for", () => {
  const ask = (reduce: boolean) =>
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({ matches: reduce && query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList
    )
  ask(false)
  expect(soft("row").transition.duration).toBeGreaterThan(0)
  vi.restoreAllMocks()
  ask(true)
  expect(soft("row").transition.duration).toBe(0)
})

function setup() {
  const time = { now: start }
  const view = render(<App storage={memoryStorage()} clock={() => time.now} />)
  const pass = (ms: number) =>
    act(() => {
      time.now += ms
      document.dispatchEvent(new Event("visibilitychange"))
    })
  return { time, pass, user: userEvent.setup(), ...view }
}

async function begin(user: ReturnType<typeof userEvent.setup>) {
  const press = screen.getByRole("button", { name: "Start a block" })
  expect(press).toHaveAttribute("data-motion", "press")
  await user.click(press)
  await user.type(screen.getByRole("textbox", { name: "I will" }), `${STEP}{Enter}{Enter}{Enter}`)
  const block = await screen.findByRole("dialog", { name: "Block" })
  await screen.findByRole("heading", { level: 1, name: STEP })
  return block
}

it("rolls the block's minutes only when they change, and eases the bar on", async () => {
  const { user, pass } = setup()
  const block = await begin(user)
  expect(block.querySelector('[data-motion="reveal"]')).not.toBeNull()
  const roll = () => block.querySelector('[data-motion="roll"]')!
  const bar = () => block.querySelector<HTMLElement>('[data-motion="bar"] > span')!
  const first = roll().firstElementChild
  expect(roll()).toHaveTextContent("0")
  expect(bar().style.transform).toBe("scaleX(0)")
  // A second, and another: the same figure stays, so nothing rolls.
  pass(1000)
  pass(1000)
  expect(roll().firstElementChild).toBe(first)
  pass(MIN)
  expect(roll()).toHaveTextContent("1")
  expect(roll().firstElementChild).not.toBe(first)
  expect(Number(bar().style.transform.slice(7, -1))).toBeCloseTo(1 / 60, 4)
})

it("moves nothing in a running block but the timer", async () => {
  const { user, pass } = setup()
  const block = await begin(user)
  pass(5 * MIN)
  const moving = [...block.querySelectorAll<HTMLElement>("[data-motion]")].map((e) => e.dataset.motion)
  expect(new Set(moving)).toEqual(new Set(["reveal", "roll", "bar"]))
  await user.keyboard("b")
  await screen.findByText("Boring break")
  const resting = [...block.querySelectorAll<HTMLElement>("[data-motion]")].map((e) => e.dataset.motion)
  expect(resting.every((m) => m === "reveal" || m === "roll")).toBe(true)
})

const MUSIC: Music = {
  can: true,
  at: "a",
  src: "x",
  turn: 1,
  playing: true,
  on: "Blade Runner ambience",
  trouble: null,
  loaded() {},
  play() {},
  toggle() {},
  next() {},
  hush() {},
  back() {},
  stop() {},
}

it("swaps the play icon and lights a new title outside a block, and neither inside one", () => {
  const { container, rerender } = render(
    <>
      <PlayBar music={MUSIC} keys={false} />
      <NowPlaying music={MUSIC} shimmer />
    </>
  )
  expect(container.querySelector('[data-motion="swap"]')).not.toBeNull()
  expect(screen.getByText("Playing: Blade Runner ambience")).toHaveAttribute("data-motion", "shimmer")
  rerender(
    <>
      <PlayBar music={MUSIC} keys={false} quiet />
      <NowPlaying music={MUSIC} />
    </>
  )
  expect(container.querySelector("[data-motion]")).toBeNull()
})

it("slides a screen in from the side it lies on", async () => {
  const { user } = setup()
  await user.keyboard("2")
  await screen.findByRole("heading", { level: 1, name: "Week" })
  expect(document.querySelector('main [data-motion="page"]')).toHaveAttribute("data-from", "right")
  await user.keyboard("1")
  await screen.findByRole("heading", { level: 1, name: "Today" })
  expect(document.querySelector('main [data-motion="page"]')).toHaveAttribute("data-from", "left")
})

it("draws Settings' switches as toggles", async () => {
  window.location.hash = "#settings"
  render(<App storage={memoryStorage()} clock={() => start} ask={fakeProgram({ now: start }).ask} />)
  const chime = await screen.findByRole("checkbox", { name: "Chime at a block's end" })
  expect(chime).toHaveAttribute("data-motion", "toggle")
  expect(within(document.body).getAllByRole("checkbox").every((c) => c.dataset.motion === "toggle")).toBe(true)
})
