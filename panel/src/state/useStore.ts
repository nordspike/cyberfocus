import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { KEY, load, parse, save } from "./persist"
import type { Note } from "./persist"
import { reduce } from "./reduce"
import type { Action, State } from "./types"

export function browserStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export type Store = {
  state: State
  now: number
  note: Note
  /** How many blocks were filed while loading: one that nobody came back to, or none. */
  filedOnLoad: number
  dispatch: (a: Action) => void
}

/**
 * The state, kept. Every action runs through `reduce` and a change is saved at once.
 * Before each action the saved copy is read, so a change is built on what another tab
 * of the panel saved, never over it.
 * The clock ticks every second while a block runs and every 30 seconds otherwise,
 * and at once when the page comes back into view or another tab saves.
 */
export function useStore(storage?: Storage | null, clock: () => number = Date.now, kept?: (s: State) => void): Store {
  const store = useMemo(() => (storage === undefined ? browserStorage() : storage), [storage])
  const [first] = useState(() => {
    const t = clock()
    const loaded = load(store, t)
    // What was saved may be from another day, or hold a block nobody came back to.
    const state = reduce(loaded.state, { t: "tick" }, t)
    return { state, note: loaded.note, filed: state.blocks.length - loaded.state.blocks.length }
  })
  const [state, setState] = useState(first.state)
  const [now, setNow] = useState(clock)
  const [note, setNote] = useState<Note>(first.note)
  const current = useRef(first.state)
  /** The saved text this tab last read or wrote. Anything else under the key is another tab's. */
  const known = useRef<string | null | undefined>(undefined)
  const unsaved = useRef(false)

  const dispatch = useCallback(
    (a: Action) => {
      const t = clock()
      setNow(t)
      const had = current.current
      let taken: State | null = null
      // A change this tab could not save is newer than anything saved, so it is kept.
      if (store && !unsaved.current) {
        try {
          const text = store.getItem(KEY)
          if (text !== known.current) {
            known.current = text
            taken = text === null ? null : parse(text)
          }
        } catch {
          // Nothing to take; carry on with what is here.
        }
      }
      const next = reduce(taken ?? had, a, t)
      if (next === had) return
      current.current = next
      setState(next)
      // What was only taken is saved already.
      if (!store || next === taken) return
      const ok = save(store, next)
      if (ok) known.current = JSON.stringify(next)
      // A saved change is handed on: the program keeps a copy for a window that holds nothing (carry.ts).
      if (ok) kept?.(next)
      unsaved.current = !ok
      setNote((n) => (ok ? (n === "not-saved" ? null : n) : "not-saved"))
    },
    [clock, store, kept]
  )

  const running = state.block !== null
  useEffect(() => {
    const tick = () => dispatch({ t: "tick" })
    // The event may be an old one that arrives late: it only says "look", and the look reads the newest.
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) tick()
    }
    const timer = window.setInterval(tick, running ? 1000 : 30_000)
    document.addEventListener("visibilitychange", tick)
    window.addEventListener("storage", onStorage)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", tick)
      window.removeEventListener("storage", onStorage)
    }
  }, [running, dispatch])

  return { state, now, note, filedOnLoad: first.filed, dispatch }
}
