import type { Day, Open } from "@/api/program"
import { isLine, isRecord } from "@/state/persist"
import type { BlockRecord, Line } from "@/state/types"

/** A person's weeks as one file: made on their computer, read on another. */
export type Report = {
  deepFocusReport: 1
  who: string
  made: number
  os: string
  build: string
  from: string
  to: string
  days: Day[]
  blocks: BlockRecord[]
  lines: Line[]
  open: Open | null
}

type Loose = Record<string, unknown>
const isObject = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === "string"
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)
const isKey = (v: unknown): v is string => isText(v) && /^\d{4}-\d{2}-\d{2}$/.test(v)
const isSpan = (v: unknown) => isObject(v) && isNumber(v.from) && isNumber(v.to)
const isShares = (v: unknown) => Array.isArray(v) && v.every((s) => isObject(s) && isText(s.name) && isNumber(s.s))
const isSaid = (v: unknown) => isObject(v) && isNumber(v.at) && isNumber(v.from) && isText(v.text) && v.text.length <= 1000
const isDay = (v: unknown): v is Day =>
  isObject(v) &&
  isKey(v.day) &&
  isText(v.strip) &&
  isObject(v.secs) &&
  Object.values(v.secs).every(isNumber) &&
  isShares(v.apps) &&
  isShares(v.sites) &&
  Array.isArray(v.gaps) &&
  v.gaps.every(isSpan) &&
  isSpan(v.long) &&
  (v.notes === undefined || (Array.isArray(v.notes) && v.notes.every(isSaid)))
const isOpen = (v: unknown): v is Open =>
  isObject(v) &&
  isNumber(v.at) &&
  isNumber(v.programs) &&
  Array.isArray(v.windows) &&
  v.windows.every((w) => isObject(w) && isText(w.app) && isText(w.title))

/**
 * A block as a report carries it: when, how long, how it ended and whether the ritual was used. No words: what was
 * written for a block (its step, the ritual's intention) stays on the computer it was written on.
 */
export const reportBlock = ({ day, started, min, steps, breaks, end, ended, ritual }: BlockRecord): BlockRecord => ({
  ...{ day, started, min, steps, breaks, end },
  ...(ended !== undefined && { ended }),
  ...(ritual && { ritual: true }),
})

/** A file's text as a report, or null when it is anything else. It is somebody else's file: no shape is taken on trust. */
export function readReport(text: string): Report | null {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(v) || v.deepFocusReport !== 1 || !isNumber(v.made) || !isKey(v.from) || !isKey(v.to)) return null
  if (!Array.isArray(v.days) || !v.days.every(isDay)) return null
  return {
    deepFocusReport: 1,
    who: isText(v.who) ? v.who.slice(0, 60) : "",
    made: v.made,
    os: isText(v.os) ? v.os : "",
    build: isText(v.build) ? v.build : "",
    from: v.from,
    to: v.to,
    days: v.days,
    blocks: Array.isArray(v.blocks) ? v.blocks.filter(isRecord) : [],
    lines: Array.isArray(v.lines) ? v.lines.filter(isLine) : [],
    open: isOpen(v.open) ? { ...v.open, error: "" } : null,
  }
}

/** A day nothing is known of. */
export const blankDay = (day: string): Day => ({
  day,
  len: 86_400,
  secs: {},
  apps: [],
  sites: [],
  strip: "x".repeat(1440),
  gaps: [],
  long: { from: 0, to: 0 },
})

/** A name as part of a file's name. */
export const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
