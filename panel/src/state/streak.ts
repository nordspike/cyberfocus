import { dayKey, weekOf } from "@/lib/time"

import type { BlockRecord } from "./types"

/** A day counts as kept with a block of this many minutes: the short block offered after a missed day keeps it too. */
export const KEPT_MIN = 25

/** A real block: 25 minutes or more, or one that ran to its own mark. A shorter stop is filed and counts for nothing. */
export const counts = (b: BlockRecord) => b.min >= KEPT_MIN || (b.len !== undefined && b.min >= b.len)

/** Finished: a real block ended with an end word, not early and not left open. */
export const finished = (b: BlockRecord) => counts(b) && (b.end === "clear and quiet" || b.end === "wired")

/** The day before a day key's, as a key. */
const dayBefore = (key: string) => {
  const [y, m, d] = key.split("-").map(Number)
  return dayKey(new Date(y, m - 1, d - 1, 12).getTime())
}

/** This week's finished blocks, and the days in a row up to today that had one. */
export function streak(blocks: BlockRecord[], now: number): { week: number; days: number } {
  const week = weekOf(now)
  const done = new Set(blocks.filter(finished).map((b) => b.day))
  let days = 0
  for (let day = dayKey(now); done.has(day); day = dayBefore(day)) days++
  return { week: blocks.filter((b) => finished(b) && week.includes(b.day)).length, days }
}

/** Yesterday had no real block (25 minutes, or its own mark), and there was a block before it: never miss twice. */
export function missedYesterday(blocks: BlockRecord[], now: number): boolean {
  const yesterday = dayBefore(dayKey(now))
  return blocks.some((b) => b.day < yesterday) && !blocks.some((b) => b.day === yesterday && counts(b))
}
