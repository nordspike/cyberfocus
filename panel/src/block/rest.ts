/**
 * One moment of a breathing rest: the word in the ring and the count under it,
 * the size the ring is on its way to and the seconds it takes to get there, and the line under the ring.
 */
export type Beat = { say: "In" | "Out" | "Hold"; count: string; size: number; over: number; note: string }

/** The ring breathed out. Breathed in it is 1. */
export const SMALL = 0.6

const IN = 4
const OUT = 6
const BREATHS = 30
const HALF = 2
const EMPTY = 60
const FULL = 15
/** One round in seconds: thirty breaths, a hold with empty lungs, one breath in and held full. */
export const ROUND = BREATHS * 2 * HALF + EMPTY + HALF + FULL

/** Slow breaths, six a minute, the way out the longer one. */
export function slow(ms: number, note = ""): Beat {
  const s = Math.floor(ms / 1000) % (IN + OUT)
  return s < IN
    ? { say: "In", count: String(IN - s), size: 1, over: IN, note }
    : { say: "Out", count: String(IN + OUT - s), size: SMALL, over: OUT, note }
}

/**
 * Rounds of fast, full breaths, each closed by two holds, the way Wim Hof teaches them.
 * As many whole rounds as the break has room for, then slow breaths to its end.
 */
export function rounds(ms: number, total: number): Beat {
  const s = Math.floor(ms / 1000)
  const whole = Math.floor(total / 1000 / ROUND)
  if (s >= whole * ROUND) {
    const why = whole === 0 ? "Too short for a round" : whole === 1 ? "The round is done" : "The rounds are done"
    return slow(ms - whole * ROUND * 1000, `${why}: slow breaths${whole ? " now" : ""}.`)
  }
  const round = `Round ${Math.floor(s / ROUND) + 1} of ${whole}`
  const t = s % ROUND
  const breathing = BREATHS * 2 * HALF
  if (t < breathing) {
    const inward = t % (2 * HALF) < HALF
    return {
      say: inward ? "In" : "Out",
      count: `${Math.floor(t / (2 * HALF)) + 1} of ${BREATHS}`,
      size: inward ? 1 : SMALL,
      over: HALF,
      note: `${round}: thirty full breaths, at a steady pace.`,
    }
  }
  if (t < breathing + EMPTY) {
    const note = `${round}: lungs empty. Breathe in sooner if you need to.`
    return { say: "Hold", count: String(breathing + EMPTY - t), size: SMALL, over: HALF, note }
  }
  if (t < breathing + EMPTY + HALF) return { say: "In", count: "", size: 1, over: HALF, note: `${round}: one full breath in.` }
  return { say: "Hold", count: String(ROUND - t), size: 1, over: HALF, note: `${round}: lungs full.` }
}
