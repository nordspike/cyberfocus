import type { Ask } from "@/api/program"

import { KEY, parse, save } from "./persist"
import { fresh } from "./reduce"
import type { State } from "./types"

/** Where the app answers on this computer. The app's own code holds the same number. */
export const APP_URL = "http://127.0.0.1:47800/"
const WORD = "#take="

export type Carried = "taken" | "kept" | "unread" | "moved" | null

/** A link that hands this copy's state to the app. What follows the # never leaves the browser. */
export const carryLink = (s: State) => `${APP_URL}${WORD}${encodeURIComponent(JSON.stringify(s))}`

const holdsNothing = (s: State) => !s.lines.length && !s.blocks.length && !s.music.length && !s.block

/**
 * The app's side: takes what the link carries, unless the app already holds lines, blocks or music.
 * A running block is never taken: a block closes the list, and only a press in the app starts one.
 */
export function take(store: Storage | null, hash: string): Carried {
  if (!store || !hash.startsWith(WORD)) return null
  let state: State | null = null
  try {
    state = parse(decodeURIComponent(hash.slice(WORD.length)))
  } catch {
    // Not a link of ours.
  }
  if (!state) return "unread"
  try {
    const own = store.getItem(KEY)
    const mine = own === null ? null : parse(own)
    if (own !== null && (!mine || !holdsNothing(mine))) return "kept"
  } catch {
    return "kept"
  }
  return save(store, { ...state, block: null }) ? "taken" : "unread"
}

/**
 * The program keeps a copy of the state: every page sends its own after each change (App). A page that holds nothing
 * takes the copy up, as CYBERFOCUS' own window does after a tab, or a browser whose data was cleared; a running block
 * is never taken. While the program holds no copy, the page that loads hands its own over: the program opens no
 * window of its own before it holds one. A page that only loads never writes over a copy, which may be the newer
 * one, and text that cannot be read is left alone, the page's and the program's. The answer gets `limit` ms: a page
 * that went on without it is not changed under the person's hands.
 */
export async function settle(store: Storage | null, ask: Ask | null, now: number, limit = 1500): Promise<Carried> {
  if (!store || !ask) return null
  try {
    const own = store.getItem(KEY)
    const mine = own === null ? fresh(now) : parse(own)
    if (!mine) return null
    const answer = ask("/api/state")
    answer.catch(() => {})
    const a = await Promise.race([answer, new Promise<null>((late) => setTimeout(late, limit, null))])
    const kept = a?.ok ? (a.data as { state?: unknown } | null)?.state : undefined
    if (kept === null) void ask("/api/state", { state: mine }).catch(() => {})
    const state = kept && holdsNothing(mine) ? parse(JSON.stringify(kept)) : null
    if (state && !holdsNothing({ ...state, block: null }) && save(store, { ...state, block: null })) return "moved"
  } catch {
    // The program does not answer: nothing is taken, and the page loads with what it has.
  }
  return null
}
