/** One minute, in milliseconds. */
export const MIN = 60_000

const two = (n: number) => String(n).padStart(2, "0")

/** The local date of a moment, as YYYY-MM-DD. A day's lines and blocks hang on this key. */
export function dayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

const HEADER = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

/** "Monday 7 December, 10:00" */
export function dateLabel(ms: number): string {
  const part: Record<string, string> = {}
  for (const p of HEADER.formatToParts(ms)) part[p.type] = p.value
  return `${part.weekday} ${part.day} ${part.month}, ${part.hour}:${part.minute}`
}

const CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })

/** The time of day of a moment: "15:20". */
export function clockAt(ms: number): string {
  return CLOCK.format(ms)
}

/** Seconds as hours and minutes: "6 h 10", "0 h 05". */
export function hm(seconds: number): string {
  const m = Math.round(seconds / 60)
  return `${Math.floor(m / 60)} h ${two(m % 60)}`
}

/** The local midnight a day key names. */
export function dayStart(key: string): number {
  const [y, m, d] = key.split("-").map(Number)
  return new Date(y, m - 1, d).getTime()
}

/** The seven day keys, Monday to Sunday, of the week a moment falls in, `back` whole weeks earlier. */
export function weekOf(ms: number, back = 0): string[] {
  const d = new Date(ms)
  // Noon: a step of whole days from here never slips over a night the clocks change.
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * back)
  return Array.from({ length: 7 }, (_, i) => dayKey(new Date(d).setDate(d.getDate() + i)))
}

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" })

/** A day key in words, as its parts: "Monday", "7", "December". */
export function dayWords(key: string): { weekday: string; day: string; month: string } {
  const part: Record<string, string> = {}
  for (const p of DAY.formatToParts(dayStart(key))) part[p.type] = p.value
  return { weekday: part.weekday, day: part.day, month: part.month }
}

/** A day key, short: "Mon 7 Dec". */
export function shortDay(key: string): string {
  const w = dayWords(key)
  return `${w.weekday.slice(0, 3)} ${w.day} ${w.month.slice(0, 3)}`
}

/** A moment, short: "Mon 7 Dec 10:00". */
export const stamp = (ms: number) => `${shortDay(dayKey(ms))} ${clockAt(ms)}`

/** A stretch of time, roughly: "12 s", "3 min", "2 h". */
export function since(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`
}

/** A countdown: whole seconds rounded up, "M:SS", never below "0:00". */
export function mmss(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${two(s % 60)}`
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`
}

export function pluralOrNo(n: number, word: string): string {
  return n ? plural(n, word) : `no ${word}s`
}

/** One slow breath before the step is written again: in for 3, hold for 2, out for 10. */
export function breath(ms: number): string {
  const s = Math.floor(ms / 1000)
  if (ms < 3000) return `In · ${3 - s}`
  if (ms < 5000) return `Hold · ${5 - s}`
  if (ms < 15_000) return `Out · ${15 - s}`
  return "Write it"
}

/** Typed or pasted text as one line: runs of white space become one space, cut at `max`. */
export function cleanText(raw: string, max: number): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, max).trim()
}
