import { useCallback, useEffect, useRef, useState } from "react"
import type { Team } from "@/team/Notice"

/** What closes, and when: in every block, and every day between `from` and `to` when both are set. */
export type Rule = { v: 1; sites: string[]; apps: string[]; from: string; to: string }

/** The program's answer to "what holds now": it decides, the panel shows. */
export type Status = {
  now: number
  closed: boolean
  until: number
  why: "block" | "hours" | ""
  goal: string
  rule: Rule
  ruleDamaged: boolean
  record: { on: boolean; paused: number; fail: boolean }
  private: string[]
  /** Browser by name: when its extension last reported. */
  heard: Record<string, number>
  /**
   * The gate, which closes the listed sites in every browser with no extension. "proven": a browser's request reached
   * the program; "obeyed": a browser read the script lately; "written": the setting holds, no browser seen.
   * "other": the computer has a proxy script of its own. "failed", "off" or "": it does not hold.
   */
  gate?: string
  /** When a browser last read the script, and when the proof last came (ms; 0 for never). */
  gateSeen?: number
  gateProven?: number
  /** The check-in's question, when one waits for its answer. */
  checkin?: Asked
  os: string
  extDir: string
  /** The copy of the program that answers. A newer one means a newer panel is there to load. */
  build: string
  who: string
  /** Nobody has gone through the first run on this computer yet. */
  fresh: boolean
  /** The firm this computer works for, with its notice; and, once, that the check-in's pictures stay on here. */
  team?: Team
  shotsKept?: boolean
}

/** The overview behind the Settings screen: which copy runs where, and whether its parts work. */
export type System = {
  build: string
  built: number
  os: string
  started: number
  port: number
  exe: string
  dir: string
  installed: boolean
  login: { can: boolean; on: boolean; path: string; here: boolean; error: string }
  update: { can: boolean; why: string; repo: string; token: boolean; checked: number; said: string; newest: boolean }
  front: { app: string; title: string; idle: number; error: string }
  record: { days: number; bytes: number; first: string; last: string }
  notes: { at: number; what: string }[]
}

/** What is open on the computer now. */
export type Open = { at: number; windows: { app: string; title: string }[]; programs: number; error: string }

export const SYSTEMS: Record<string, string> = { windows: "Windows", darwin: "macOS" }

export type Share = { name: string; id?: string; in?: string; browser?: boolean; s: number }
export type Span = { from: number; to: number }
/** One day of the record. Times are Unix seconds; `strip` holds one letter a minute. */
export type Day = {
  day: string
  len: number
  secs: Record<string, number>
  apps: Share[]
  sites: Share[]
  strip: string
  gaps: Span[]
  long: Span
  notes?: Said[]
}

/** The check-in's question: when it came due, since when it asks, and whether a picture was kept with it. */
export type Asked = { due: number; since: number; shot: boolean }
export type CheckSet = { v: 1; on: boolean; every: number; show: "quiet" | "window" | "sound"; shots: boolean; keep: number }
/** What he said he was doing from `from` to `at` (Unix seconds). */
export type Said = { at: number; from: number; text: string }

export type Answer = { ok: boolean; status: number; data: unknown }
/** One request to the program on this computer: a body makes it a POST. `leaving`: sent as the window goes. Tests pass their own. */
export type Ask = (path: string, body?: unknown, leaving?: boolean) => Promise<Answer>

export const realAsk: Ask = async (path, body, leaving) => {
  const text = body === undefined ? undefined : JSON.stringify(body)
  const res = await fetch(path, {
    method: text === undefined ? "GET" : "POST",
    // The mark every route asks for. A page elsewhere cannot send it.
    headers: { "X-Deep-Focus-Api": "1", ...(text !== undefined && { "Content-Type": "application/json" }) },
    body: text,
    // A change sent as the window goes still arrives. The browser allows that for 64 KiB at a time, so only then, and only if it fits.
    keepalive: leaving === true && text !== undefined && new TextEncoder().encode(text).length <= 60_000,
  })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    // An answer without a body is still an answer.
  }
  return { ok: res.ok, status: res.status, data }
}

/** none: no program behind this page (a copy on disk). wait: not asked yet. up, down: it answers, or it does not. */
export type Reach = "none" | "wait" | "up" | "down"

export type Program = {
  status: Status | null
  reach: Reach
  refresh: () => void
  /** Sends a change: the state after it, or the sentence that says why not. */
  send: (path: string, body: unknown) => Promise<Status | string>
  /**
   * Changes the list. One change at a time, each made from the list as the one before left it,
   * so names typed faster than the program answers are neither lost nor mixed. Gives the list before and after.
   */
  change: (make: (rule: Rule) => Partial<Rule>) => Promise<{ before: Rule; after: Rule } | string>
}

export const SILENT = "Deep Focus on this computer does not answer."

/** One of the program's answers a screen shows: asked at once, every half minute in view, and when asked again. */
export function useAsked<T>(ask: Ask | null, path: string) {
  const [data, setData] = useState<T | null>(null)
  // An answer asked before a change and landing after it is old news.
  const taken = useRef(0)
  const again = useCallback(() => {
    if (!ask) return
    const asked = taken.current
    ask(path).then(
      (a) => a.ok && asked === taken.current && setData(a.data as T),
      () => {}
    )
  }, [ask, path])
  const take = useCallback((next: T) => {
    taken.current++
    setData(next)
  }, [])
  useEffect(() => {
    again()
    const timer = window.setInterval(() => document.visibilityState === "visible" && again(), 30_000)
    return () => window.clearInterval(timer)
  }, [again])
  return { data, again, take }
}

/** The program's state: asked every half minute while the page is in view, after every change, and when what is closed opens. */
export function useProgram(ask: Ask | null): Program {
  const [status, setStatus] = useState<Status | null>(null)
  const [reach, setReach] = useState<Reach>(ask ? "wait" : "none")
  // The list as the program last gave it, how many changes it has answered, and the change now on its way.
  const newest = useRef<Rule | null>(null)
  const answered = useRef(0)
  const turn = useRef<Promise<unknown>>(Promise.resolve())
  const take = useCallback((s: Status) => {
    newest.current = s.rule
    setStatus(s)
  }, [])

  const refresh = useCallback(() => {
    if (!ask) return
    const asked = answered.current
    ask("/api/now").then(
      (a) => {
        // An answer made before a change and landing after it is old news.
        if (asked !== answered.current) return
        if (a.ok) take(a.data as Status)
        setReach(a.ok ? "up" : "down")
      },
      () => setReach("down")
    )
  }, [ask, take])

  useEffect(() => {
    if (!ask) return
    refresh()
    const seen = () => document.visibilityState === "visible" && refresh()
    const timer = window.setInterval(seen, 30_000)
    document.addEventListener("visibilitychange", seen)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", seen)
    }
  }, [ask, refresh])

  const until = status?.closed ? status.until : 0
  useEffect(() => {
    if (!until) return
    const timer = window.setTimeout(refresh, Math.max(0, until - Date.now()) + 500)
    return () => window.clearTimeout(timer)
  }, [until, refresh])

  const send = useCallback(
    async (path: string, body: unknown) => {
      if (!ask) return SILENT
      try {
        const a = await ask(path, body)
        setReach("up")
        if (a.ok) {
          answered.current++
          take(a.data as Status)
          return a.data as Status
        }
        const said = (a.data as { error?: unknown } | null)?.error
        return typeof said === "string" ? said : "Deep Focus could not do that."
      } catch {
        setReach("down")
        return SILENT
      }
    },
    [ask, take]
  )

  const change = useCallback<Program["change"]>(
    (make) => {
      const mine = turn.current.then(async () => {
        const before = newest.current
        if (!before) return SILENT
        const out = await send("/api/rule", { ...before, ...make(before) })
        return typeof out === "string" ? out : { before, after: out.rule }
      })
      turn.current = mine
      return mine
    },
    [send]
  )

  return { status, reach, refresh, send, change }
}
