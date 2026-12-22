import { fresh } from "./reduce"
import type { Block, BlockRecord, Line, State, Track } from "./types"

/**
 * Where the state is kept until the helper exists: the browser's own storage.
 * The helper's local API replaces this file and nothing else.
 */
export const KEY = "lock-panel"
/** Text that could not be read is copied here before anything is written over it. */
export const KEY_DAMAGED = "lock-panel.damaged"

export type Note = "damaged" | "no-storage" | "not-saved" | null

const VIEWS = ["work", "write", "more", "break", "end"]
const ENDS = ["clear and quiet", "wired", "ended early", "left open"]
const RESTS = ["breathe", "rounds", "nsdr"]

type Loose = Record<string, unknown>
const isObject = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === "string"
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)
const isFlag = (v: unknown): v is boolean => typeof v === "boolean"
const isMoment = (v: unknown) => v === null || isNumber(v)

export const isLine = (v: unknown): v is Line =>
  isObject(v) && isText(v.id) && isText(v.text) && v.text !== "" && isFlag(v.done) && isText(v.since)

const isBlock = (v: unknown): v is Block =>
  isObject(v) &&
  isText(v.goal) &&
  isNumber(v.started) &&
  isNumber(v.t0) &&
  isNumber(v.len) &&
  isFlag(v.asked) &&
  isNumber(v.steps) &&
  isNumber(v.breaks) &&
  isText(v.view) &&
  VIEWS.includes(v.view) &&
  isMoment(v.writeAt) &&
  isMoment(v.breakEnd) &&
  isMoment(v.endAt) &&
  (v.ritual === undefined || isFlag(v.ritual)) &&
  (v.first === undefined || isText(v.first))

export const isRecord = (v: unknown): v is BlockRecord =>
  isObject(v) &&
  isText(v.day) &&
  isNumber(v.started) &&
  isNumber(v.min) &&
  isNumber(v.steps) &&
  isNumber(v.breaks) &&
  isText(v.end) &&
  ENDS.includes(v.end) &&
  (v.goal === undefined || isText(v.goal)) &&
  (v.ended === undefined || isNumber(v.ended)) &&
  (v.ritual === undefined || isFlag(v.ritual)) &&
  (v.len === undefined || isNumber(v.len))

const isTrack = (v: unknown): v is Track =>
  isObject(v) &&
  isText(v.id) &&
  isText(v.title) &&
  v.title !== "" &&
  (v.kind === "video" || v.kind === "list") &&
  isText(v.ref) &&
  v.ref !== ""

/** The saved text as a state, or null when it is anything else. Nothing is guessed or repaired. */
export function parse(text: string): State | null {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return null
  }
  if (
    !isObject(v) ||
    v.v !== 1 ||
    !isText(v.day) ||
    !isNumber(v.seq) ||
    !Array.isArray(v.lines) ||
    !v.lines.every(isLine) ||
    new Set(v.lines.map((l) => l.id)).size !== v.lines.length ||
    !(v.block === null || isBlock(v.block)) ||
    !Array.isArray(v.blocks) ||
    !v.blocks.every(isRecord) ||
    !isFlag(v.keys)
  ) {
    return null
  }
  // A state saved before music existed has no list: that is an empty one, not damage.
  const music = v.music === undefined ? [] : v.music
  if (!Array.isArray(music) || !music.every(isTrack) || new Set(music.map((m) => m.id)).size !== music.length) {
    return null
  }
  // A state saved before the break had rests breathes slowly: the default, not damage.
  const rest = v.rest === undefined ? "breathe" : v.rest
  if (!isText(rest) || !RESTS.includes(rest)) return null
  // A state saved while there was a white theme names one. There is one look now, so the name is dropped, not refused.
  const kept: Loose = { ...v, music, rest }
  delete kept.theme
  if (!isFlag(kept.auto)) delete kept.auto
  return kept as State
}

export function load(store: Storage | null, now: number): { state: State; note: Note } {
  if (!store) return { state: fresh(now), note: "no-storage" }
  let text: string | null
  try {
    text = store.getItem(KEY)
  } catch {
    return { state: fresh(now), note: "no-storage" }
  }
  if (text === null) return { state: fresh(now), note: null }
  const state = parse(text)
  if (state) return { state, note: null }
  try {
    store.setItem(KEY_DAMAGED, text)
  } catch {
    // The copy is a courtesy. The original stays under KEY until the next save.
  }
  return { state: fresh(now), note: "damaged" }
}

export function save(store: Storage | null, s: State): boolean {
  if (!store) return false
  try {
    store.setItem(KEY, JSON.stringify(s))
    return true
  } catch {
    return false
  }
}
