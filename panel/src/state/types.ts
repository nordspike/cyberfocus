/** One of the day's three lines. `since` is the day it was first written. */
export type Line = { id: string; text: string; done: boolean; since: string }

export type EndWord = "clear and quiet" | "wired" | "ended early" | "left open"

export type BlockView = "work" | "write" | "more" | "break" | "end"

/** What fills the boring break: slow breaths, rounds of fast breaths with a hold, or the spoken rest. */
export type Rest = "breathe" | "rounds" | "nsdr"

/**
 * A running block.
 * `started` is the true start and never moves. `t0` is where the clock counts from:
 * it moves when "one more" is taken late, so the wait at the mark is not counted.
 * The length mark is at `t0` plus `len` minutes. `asked` means the mark is reached
 * and "Just one more?" waits for an answer; the clock stands still meanwhile.
 * `endAt` is the moment End was pressed: the clock stands there while "How is your head?" waits.
 */
export type Block = {
  goal: string
  started: number
  t0: number
  len: number
  asked: boolean
  steps: number
  breaks: number
  view: BlockView
  writeAt: number | null
  breakEnd: number | null
  endAt: number | null
  /** Started through the ritual (cue, intention, first two minutes, the room). */
  ritual?: boolean
  /** The first two minutes, as written in the ritual. Kept on this computer only: never filed, never reported. */
  first?: string
}

/** A finished block. `goal` (the last step's words) and `ended` came later: blocks filed before them have neither. */
export type BlockRecord = {
  day: string
  started: number
  min: number
  steps: number
  breaks: number
  end: EndWord
  goal?: string
  ended?: number
  /** Started through the ritual. */
  ritual?: boolean
  /** The minutes it was set for, at its end. Blocks filed before it was kept have none. */
  len?: number
}

/** One thing to play: a YouTube video or a playlist, under a name. */
export type Track = { id: string; title: string; kind: "video" | "list"; ref: string }

export type State = {
  v: 1
  day: string
  seq: number
  lines: Line[]
  block: Block | null
  blocks: BlockRecord[]
  music: Track[]
  keys: boolean
  rest: Rest
  /** A block starts as the app opens. Set on at a new install's first run; a copy from before has none, so it starts nothing. */
  auto?: boolean
}

export type Action =
  | { t: "line/add"; text: string }
  | { t: "line/tick"; id: string; done: boolean }
  | { t: "line/order"; ids: string[] }
  | { t: "line/remove"; id: string }
  | { t: "line/restore"; line: Line; at: number }
  | { t: "block/start"; goal: string; len?: number; first?: string; ritual?: boolean }
  | { t: "block/view"; view: "work" | "write" | "break" | "end" }
  | { t: "block/break"; min: number }
  | { t: "block/step"; text: string }
  | { t: "block/stop"; end?: "clear and quiet" | "wired" }
  | { t: "music/add"; link: string }
  | { t: "music/name"; id: string; title: string; heard?: boolean }
  | { t: "music/order"; ids: string[] }
  | { t: "music/remove"; id: string }
  | { t: "music/restore"; track: Track; at: number }
  | { t: "tick" }
  | { t: "keys"; on: boolean }
  | { t: "rest"; rest: Rest }
  | { t: "auto"; on: boolean }
