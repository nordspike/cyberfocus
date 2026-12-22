import { cleanText, dayKey, MIN } from "@/lib/time"

import type { Block, BlockRecord, EndWord, Rest } from "./types"

export const BLOCK_MIN = 60
export const BREAK_MIN = 5
/** The minutes a break starts with, by what fills it. One round of breaths fits in five; the spoken rest takes its own length. */
export const REST_MIN: Record<Rest, number> = { breathe: BREAK_MIN, rounds: BREAK_MIN, nsdr: 11 }
export const MORE_MIN = 15
export const GOAL_MIN = 4
export const GOAL_MAX = 120
/** A block whose clock has stood this long past its mark is filed as left open. */
export const LEFT_OPEN_MIN = 60

/** The moment of the length mark. */
const mark = (b: Block) => b.t0 + b.len * MIN

export const LEN_MIN = 10
export const LEN_MAX = 180

/** How a block is started: its length, and through the ritual with its first two minutes. */
export type Start = { len?: number; ritual?: boolean; first?: string }

/** A new block on one written step, or null when the step is too short to be one. */
export function startBlock(goal: string, now: number, how: Start = {}): Block | null {
  const step = cleanText(goal, GOAL_MAX)
  if (step.length < GOAL_MIN) return null
  const len = Math.round(how.len ?? BLOCK_MIN)
  const first = cleanText(how.first ?? "", GOAL_MAX)
  return {
    ...(how.ritual && { ritual: true }),
    ...(first && { first }),
    goal: step,
    started: now,
    t0: now,
    len: Number.isFinite(len) ? Math.min(LEN_MAX, Math.max(LEN_MIN, len)) : BLOCK_MIN,
    asked: false,
    steps: 1,
    breaks: 0,
    view: "work",
    writeAt: null,
    breakEnd: null,
    endAt: null,
  }
}

/** The clock. At the mark the work view gives way to "Just one more?", once. */
export function tickBlock(b: Block, now: number): Block {
  if (b.asked || b.view !== "work" || now < mark(b)) return b
  return { ...b, view: "more", asked: true }
}

/**
 * Minutes on the block. The clock waits at the mark, so this never passes the length,
 * and it stands where End was pressed until the end word is given.
 */
export function blockMinutes(b: Block, now: number): number {
  if (b.asked) return b.len
  return Math.max(0, Math.min(b.len, Math.floor(((b.endAt ?? now) - b.t0) / MIN)))
}

export function showView(b: Block, view: "work" | "write" | "break" | "end", now: number, fill: Rest = "breathe"): Block {
  // A second click on the same button lands here: no second break, no restarted breath.
  if (b.view === view) return b
  const rest = { ...b, writeAt: null, breakEnd: null, endAt: null }
  switch (view) {
    case "write":
      return { ...rest, view, writeAt: now }
    case "break":
      return { ...rest, view, breaks: b.breaks + 1, breakEnd: now + REST_MIN[fill] * MIN }
    case "end":
      return { ...rest, view, endAt: now }
    case "work":
      // While the question is open there is no work view to go back to.
      return { ...rest, view: b.asked ? "more" : "work" }
  }
}

export function setBreak(b: Block, min: number, now: number): Block {
  if (b.view !== "break") return b
  return { ...b, breakEnd: now + min * MIN }
}

/**
 * The step, written again, from the write view or from the question.
 * New words replace it and count; no words keep it.
 * From "Just one more?" the clock goes on from the mark and the block grows by 15 minutes.
 */
export function writeStep(b: Block, text: string, now: number): Block {
  if (b.view !== "write" && b.view !== "more") return b
  const step = cleanText(text, GOAL_MAX)
  const next: Block = {
    ...b,
    goal: step || b.goal,
    steps: b.steps + (step ? 1 : 0),
    view: "work",
    writeAt: null,
    breakEnd: null,
  }
  if (!b.asked) return next
  return { ...next, t0: now - b.len * MIN, len: b.len + MORE_MIN, asked: false }
}

export function isLeftOpen(b: Block, now: number): boolean {
  return now - mark(b) > LEFT_OPEN_MIN * MIN
}

export function finishBlock(b: Block, now: number, end: EndWord): BlockRecord {
  return {
    day: dayKey(b.started),
    started: b.started,
    min: blockMinutes(b, now),
    steps: b.steps,
    breaks: b.breaks,
    end,
    goal: b.goal,
    // Where the clock stood: at End when it was pressed, and never past the mark, where it waits.
    ended: Math.min(b.endAt ?? now, mark(b)),
    len: b.len,
    // Whether the ritual was used, and nothing of what was written in it.
    ...(b.ritual && { ritual: true }),
  }
}
