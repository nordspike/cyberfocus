import { useCallback, useEffect, useRef, useState } from "react"

import { SILENT } from "@/api/program"
import type { Answer, Ask } from "@/api/program"
import { readDataUrl } from "@/lib/file"

export type Note = { id: string; text: string; made: number; changed: number }
type Open = { id: string; text: string }

/** The notebook the program keeps, as the screen needs it. It outlives the screen: a note is saved wherever he goes next. */
export type Notebook = {
  /** The notes as the program has them, newest first: null until it has answered. */
  list: Note[] | null
  /** Files in the notes folder the program could not read. */
  unread: number
  /** The open note, with its text as it is on the page. */
  cur: Open | null
  /** Something written is not confirmed by the program yet. */
  unsaved: boolean
  /** What the program said when it last did not do what the notebook asked. */
  said: string
  /** The open note as it is this moment, for what finishes later than it began. */
  peek: () => Open | null
  load: () => void
  open: (id: string) => void
  create: () => Promise<void>
  edit: (text: string) => void
  /** Sets the open note aside. Gives it, or the sentence that says why not. */
  remove: () => Promise<Note | string>
  restore: (id: string) => Promise<void>
  /** Hands one picture to the program. Gives the name it is kept under, or the sentence that says why not. */
  addPic: (file: Blob) => Promise<{ name: string } | string>
  /** A picture as an address an image can show, or null when the program does not have it. */
  pic: (name: string) => Promise<string | null>
}

const WAIT = 600 // ms after the last letter before a note is sent
const AGAIN = 3_000 // ms before what did not arrive is sent again
const PIC_MAX = 10 * 1024 * 1024
const NOTE_MAX = 200_000 // signs: the program counts letters, which are never more
const FULL = "A note holds about 200,000 letters. Put the rest in a second note."

const sentence = (a: Answer, or: string) => {
  const said = (a.data as { error?: unknown } | null)?.error
  return typeof said === "string" ? said : or
}
const newestFirst = (a: Note, b: Note) => b.changed - a.changed || (a.id < b.id ? 1 : -1)

export function useNotebook(ask: Ask | null): Notebook {
  const [list, setList] = useState<Note[] | null>(null)
  const [unread, setUnread] = useState(0)
  const [cur, setCur] = useState<Open | null>(null)
  const [unsaved, setUnsaved] = useState(false)
  const [said, setSaid] = useState("")
  // The same list and open note, for what runs between two paintings of the screen.
  const have = useRef<Note[]>([])
  const now = useRef<Open | null>(null)
  // Note by note, the newest text the program has not confirmed. One round of sending at a time.
  const dirty = useRef(new Map<string, string>())
  const going = useRef<Promise<string> | null>(null)
  const timer = useRef(0)
  const pics = useRef(new Map<string, Promise<string | null>>())

  const show = useCallback((next: Note[]) => {
    have.current = next
    setList(next)
  }, [])
  const point = useCallback((next: Open | null) => {
    now.current = next
    setCur(next)
  }, [])
  const took = useCallback((note: Note) => show([note, ...have.current.filter((n) => n.id !== note.id)].sort(newestFirst)), [show])
  const open = useCallback(
    (id: string) => {
      const note = have.current.find((n) => n.id === id)
      if (note) point({ id, text: dirty.current.get(id) ?? note.text })
    },
    [point]
  )

  // One note's newest text to the program, and after it what was written meanwhile. Gives why it was not taken, or "".
  const send = useCallback(
    async (id: string, leaving = false): Promise<string> => {
      for (;;) {
        const text = dirty.current.get(id)
        if (text === undefined || !ask) return ""
        try {
          const a = await ask("/api/notes", { id, text }, leaving)
          if (a.ok) took((a.data as { note: Note }).note)
          // Confirmed, or a note that is gone for good: either way this text is not sent again.
          if ((a.ok || a.status === 404) && dirty.current.get(id) === text) dirty.current.delete(id)
          if (!a.ok) return sentence(a, "The note could not be saved.")
        } catch {
          // No answer, or one that cannot be read: the text waits and is sent again.
          return SILENT
        }
      }
    },
    [ask, took]
  )
  // Sends what waits, every note on its own, so one that is not taken holds back no other. Gives why not, or "".
  const flush = useCallback((): Promise<string> => {
    window.clearTimeout(timer.current)
    if (!ask) return Promise.resolve("")
    going.current ??= Promise.all([...dirty.current.keys()].map((id) => send(id))).then((whys) => {
      going.current = null
      const why = whys.find(Boolean) ?? ""
      // Written meanwhile in another note: that goes next.
      if (!why && dirty.current.size) return fresh.current.flush()
      setSaid(why)
      setUnsaved(dirty.current.size > 0)
      if (dirty.current.size) timer.current = window.setTimeout(() => void fresh.current.flush(), AGAIN)
      return why
    })
    return going.current
  }, [ask, send])
  const fresh = useRef({ flush, send })
  useEffect(() => {
    fresh.current = { flush, send }
  }, [flush, send])

  // A window that is closed, hidden or loaded anew sends every waiting note at once, whatever is on its way already.
  useEffect(() => {
    const leave = () => [...dirty.current.keys()].forEach((id) => void fresh.current.send(id, true))
    const hidden = () => document.visibilityState === "hidden" && leave()
    window.addEventListener("pagehide", leave)
    document.addEventListener("visibilitychange", hidden)
    return () => {
      window.removeEventListener("pagehide", leave)
      document.removeEventListener("visibilitychange", hidden)
      window.clearTimeout(timer.current)
    }
  }, [])

  const load = useCallback(() => {
    ask?.("/api/notes").then(
      (a) => {
        if (!a.ok) return
        const got = a.data as { notes: Note[]; unread: number }
        show(got.notes)
        setUnread(got.unread)
        // Arriving, the newest note is open.
        if (!now.current && got.notes[0]) open(got.notes[0].id)
      },
      () => {}
    )
  }, [ask, show, open])

  const edit = useCallback(
    (text: string) => {
      const was = now.current
      if (!was) return
      const id = was.id
      // A full note takes no more. Said here, before the program has to say the same.
      if (text.length > NOTE_MAX && text.length > was.text.length) return setSaid(FULL)
      point({ id, text })
      dirty.current.set(id, text)
      setUnsaved(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => void fresh.current.flush(), WAIT)
    },
    [point]
  )

  // One change of the notebook itself: the note the program answers with, or the sentence that says why not.
  const change = useCallback(
    async (path: string, body: unknown, or: string): Promise<Note | string> => {
      if (!ask) return SILENT
      try {
        const a = await ask(path, body)
        return a.ok ? (a.data as { note: Note }).note : sentence(a, or)
      } catch {
        return SILENT
      }
    },
    [ask]
  )
  const arrive = useCallback(
    (got: Note | string) => {
      setSaid(typeof got === "string" ? got : "")
      if (typeof got === "string") return
      took(got)
      open(got.id)
    },
    [took, open]
  )
  const create = useCallback(async () => arrive(await change("/api/notes", { id: "", text: "" }, "The note could not be made.")), [arrive, change])
  const restore = useCallback(async (id: string) => arrive(await change("/api/notes/restore", { id }, "The note could not be brought back.")), [arrive, change])
  const remove = useCallback(async () => {
    const id = now.current?.id
    if (!id) return ""
    // First every word of it goes to the program, so the note set aside is whole.
    await flush()
    // Words the program has not taken are not deleted with their note: the notebook says why they wait.
    if (dirty.current.has(id)) return ""
    const gone = await change("/api/notes/delete", { id }, "The note could not be deleted.")
    if (typeof gone === "string") return gone
    dirty.current.delete(id)
    show(have.current.filter((n) => n.id !== id))
    point(null)
    if (have.current[0]) open(have.current[0].id)
    return gone
  }, [flush, change, show, point, open])

  const addPic = useCallback(
    async (file: Blob) => {
      if (!ask) return SILENT
      if (file.size > PIC_MAX) return "A picture can be up to 10 MB."
      try {
        const url = await readDataUrl(file)
        const a = await ask("/api/notes/pic", { data: url.slice(url.indexOf(",") + 1) })
        return a.ok ? (a.data as { name: string }) : sentence(a, "The picture could not be saved.")
      } catch {
        return SILENT
      }
    },
    [ask]
  )
  const pic = useCallback(
    (name: string) => {
      const kept = pics.current.get(name)
      if (kept || !ask) return kept ?? Promise.resolve(null)
      const asked = ask(`/api/notes/pic?name=${name}`).then(
        (a) => (a.ok ? `data:${(a.data as { type: string }).type};base64,${(a.data as { data: string }).data}` : null),
        () => null
      )
      pics.current.set(name, asked)
      // One that did not come is asked for again the next time it is shown.
      void asked.then((src) => src === null && pics.current.delete(name))
      return asked
    },
    [ask]
  )

  const peek = useCallback(() => now.current, [])
  return { list, unread, cur, unsaved, said, peek, load, open, create, edit, remove, restore, addPic, pic }
}
