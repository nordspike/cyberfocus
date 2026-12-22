import { Search, SquarePen, Trash2, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useCallback, useEffect, useLayoutEffect, useState } from "react"
import type { ClipboardEvent, KeyboardEvent } from "react"

import { cn } from "cn"

import type { Reach } from "@/api/program"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { soft, still } from "@/lib/motion"
import { clockAt, dateLabel, dayKey, plural, shortDay } from "@/lib/time"
import { Absent, Page } from "@/shell/Page"

import { brief, isPic, parts, whole, withoutPic, withPics } from "./text"
import type { Note, Notebook } from "./useNotebook"

const QUIET = "text-sm text-muted-foreground"
// The note's own fields: no box around them, the caret is their mark (see index.css).
const FIELD = "field-sizing-content w-full resize-none bg-transparent placeholder:text-muted-foreground"

/** The pictures a paste brings. A copy out of a document brings its words and a picture of them: the words are what he means. */
const pasted = (d: Pick<DataTransfer, "files" | "getData"> | null) =>
  !d || d.getData("text/plain") ? [] : [...d.files].filter((f) => f.type.startsWith("image/"))

/** One picture of a note: shown to the width of the note, in full size on a press, and with its way out. */
function Pic({ name, n, load, onRemove }: { name: string; n: number; load: Notebook["pic"]; onRemove: () => void }) {
  // The address this name stands for: null when the program does not have the picture.
  const [got, setGot] = useState<{ name: string; src: string | null } | null>(null)
  const [full, setFull] = useState(false)
  useEffect(() => {
    let here = true
    void load(name).then((src) => here && setGot({ name, src }))
    return () => {
      here = false
    }
  }, [name, load])
  const src = got?.name === name ? got.src : undefined
  return (
    <figure className="min-w-0">
      {/* As wide as the picture, so its way out sits in the picture's own corner, and never narrower than that takes. */}
      <div className="relative min-h-12 w-fit max-w-full min-w-24">
        {src ? (
          <div className="-m-1 overflow-auto p-1">
            <button
              type="button"
              aria-pressed={full}
              aria-label={`Picture ${n} in full size`}
              onClick={() => setFull(!full)}
              className={cn("block rounded-lg", full ? "cursor-zoom-out" : "max-w-full cursor-zoom-in")}
            >
              <img src={src} alt={`Picture ${n}`} className={cn("block rounded-[inherit]", full ? "max-w-none" : "h-auto max-w-full")} />
            </button>
          </div>
        ) : (
          <p className={cn(QUIET, "flex min-h-12 items-center pr-12")}>
            {src === null ? "This picture is not on this computer." : "Fetching the picture."}
          </p>
        )}
        {/* On black of its own, so it shows on any picture. */}
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Remove picture ${n}`}
          title="Remove this picture"
          onClick={onRemove}
          className="absolute top-2 right-2 rounded-full bg-background"
        >
          <X />
        </Button>
      </div>
    </figure>
  )
}

type Props = {
  book: Notebook
  reach: Reach
  now: number
  notify: (text: string, undo?: () => void) => void
}

/**
 * The notebook: the notes on the left, the open one on the right. A note is text, with pictures pasted or dropped into it.
 * Its first line is its title, in a field of its own over the rest: Enter, Backspace, Delete and the arrows pass between
 * the two as they would inside one text.
 */
export function Notes({ book, reach, now, notify }: Props) {
  const { list, cur, load, open, create, edit, addPic, peek } = book
  const [find, setFind] = useState("")
  // The words of a search just cleared, while they dissolve (transitions.dev, input clear with dissolve). Not where less motion is asked for.
  const [gone, setGone] = useState<{ text: string; n: number } | null>(null)
  useEffect(() => {
    if (!gone) return
    const t = window.setTimeout(() => setGone(null), 400)
    return () => window.clearTimeout(t)
  }, [gone])
  // Why a picture or a delete was refused, and whether a picture is on its way.
  const [said, setSaid] = useState("")
  const [adding, setAdding] = useState(false)
  // The field the caret goes to once it is on screen, and the place in it.
  const [caret, setCaret] = useState<{ part: number | "title"; pos: number } | null>(null)
  useEffect(load, [load])
  useLayoutEffect(() => {
    if (!caret) return
    const field = document.querySelector<HTMLTextAreaElement>(caret.part === "title" ? "#note-title" : `textarea[data-part="${caret.part}"]`)
    field?.focus()
    field?.setSelectionRange(caret.pos, caret.pos)
  }, [caret])

  // Pictures into the open note: at the caret of one text part, or at the note's end. Without an open note a new one takes them.
  const insert = useCallback(
    async (files: Blob[], at?: { part: number; pos: number }) => {
      if (!files.length) return
      if (!peek()) await create()
      const id = peek()?.id
      if (!id) return
      setAdding(true)
      const names: string[] = []
      let why = ""
      for (const file of files) {
        const got = await addPic(file)
        if (typeof got === "string") why = got
        else names.push(got.name)
      }
      setAdding(false)
      setSaid(why)
      // He may have written on while the picture was on its way: it goes into the text as it is now.
      const now = peek()
      if (!names.length || now?.id !== id) return
      const next = withPics(now.text, names, at)
      edit(next.text)
      setCaret({ part: next.part, pos: 0 })
    },
    [peek, create, addPic, edit]
  )
  // A picture file dropped anywhere on the page goes into the note. Without this the browser would leave the panel for the file.
  // So does a picture pasted with no field of the note in focus: a field takes its own paste, at its caret.
  useEffect(() => {
    const files = (e: DragEvent) => e.dataTransfer?.types.includes("Files") === true
    const over = (e: DragEvent) => files(e) && e.preventDefault()
    const drop = (e: DragEvent) => {
      if (!files(e)) return
      e.preventDefault()
      void insert([...(e.dataTransfer?.files ?? [])])
    }
    const paste = (e: globalThis.ClipboardEvent) => {
      const pics = e.defaultPrevented ? [] : pasted(e.clipboardData)
      if (!pics.length) return
      e.preventDefault()
      void insert(pics)
    }
    window.addEventListener("dragover", over)
    window.addEventListener("drop", drop)
    window.addEventListener("paste", paste)
    return () => {
      window.removeEventListener("dragover", over)
      window.removeEventListener("drop", drop)
      window.removeEventListener("paste", paste)
    }
  }, [insert])

  if (list === null) {
    return (
      <Page title="Notes">
        <Absent reach={reach === "up" ? "wait" : reach} what="notebook" />
      </Page>
    )
  }
  const live = (n: Note) => (n.id === cur?.id ? cur.text : n.text)
  const q = find.trim().toLowerCase()
  const shown = list.map((n) => ({ n, b: brief(live(n)) })).filter(({ b }) => b.words.includes(q))
  const changed = list.find((n) => n.id === cur?.id)?.changed
  const when = (ms: number) => (dayKey(ms) === dayKey(now) ? clockAt(ms) : shortDay(dayKey(ms)))
  const body = cur ? parts(cur.text) : []
  // The first text part is the title's line and what stands under it.
  const first = body[0] && !isPic(body[0]) ? body[0].text : ""
  const cut = first.indexOf("\n")
  const title = cut < 0 ? first : first.slice(0, cut)
  const under = cut < 0 ? "" : first.slice(cut + 1)
  const setPart = (i: number, text: string) => edit(whole(body.map((was, k) => (k === i ? { text } : was))))
  const END = { part: "title", pos: title.length } as const

  const fresh = async () => {
    // One empty note is enough: the one that is there is opened in place of another.
    const blank = list.find((n) => live(n) === "")
    if (blank) open(blank.id)
    else await create()
    setFind("")
    setCaret({ part: "title", pos: 0 })
  }
  /** A picture pasted into a field of the note goes to `pos` of its text part. */
  const paste = (e: ClipboardEvent<HTMLTextAreaElement>, part: number, pos: number) => {
    const files = pasted(e.clipboardData)
    if (!files.length) return
    e.preventDefault()
    void insert(files, { part, pos })
  }
  const titleKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const f = e.currentTarget
    const atEnd = f.selectionStart === title.length && f.selectionEnd === title.length
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      // The title is one line: Enter ends it, and what stood after the caret goes down with it.
      e.preventDefault()
      setPart(0, title.slice(0, f.selectionStart) + "\n" + title.slice(f.selectionEnd) + (cut < 0 ? "" : "\n" + under))
      setCaret({ part: 0, pos: 0 })
    } else if ((e.key === "ArrowDown" || e.key === "ArrowRight") && atEnd && !e.shiftKey) {
      e.preventDefault()
      setCaret({ part: 0, pos: 0 })
    } else if (e.key === "Delete" && atEnd && cut >= 0) {
      e.preventDefault()
      setPart(0, title + under)
      setCaret(END)
    }
  }
  const underKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const f = e.currentTarget
    if (f.selectionStart !== 0 || f.selectionEnd !== 0) return
    if (e.key === "Backspace") {
      e.preventDefault()
      if (cut >= 0) setPart(0, title + under)
      setCaret(END)
    } else if ((e.key === "ArrowUp" || e.key === "ArrowLeft") && !e.shiftKey) {
      e.preventDefault()
      setCaret(END)
    }
  }
  const takeOut = (k: number, name: string) => {
    if (!cur) return
    const { id, text: before } = cur
    const after = withoutPic(before, k)
    edit(after)
    notify("Picture removed.", () => {
      const now = peek()
      // Back where it stood while nothing else changed, at the end otherwise.
      if (now?.id === id) edit(now.text === after ? before : withPics(now.text, [name]).text)
    })
  }
  const del = async () => {
    const gone = await book.remove()
    setSaid(typeof gone === "string" ? gone : "")
    if (typeof gone !== "string") notify("Note deleted.", () => void book.restore(gone.id))
  }

  return (
    <Page
      title="Notes"
      aside={
        <Button variant="ghost" size="lg" onClick={() => void fresh()} className="-mr-4 text-foreground">
          <SquarePen />
          New note
        </Button>
      }
    >
      {(book.said || said) && (
        <p role="alert" className="rounded-lg border border-foreground px-4 py-3">
          {book.said || said}
          {book.said && book.unsaved && " Not saved yet: what you wrote stays on this page and is sent again every few seconds."}
        </p>
      )}
      <div className="grid gap-x-10 gap-y-6 wide:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="grid content-start gap-3">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search the notes"
              placeholder="Search"
              value={find}
              onChange={(e) => {
                if (!e.target.value && find.trim() && !still()) setGone({ text: find, n: (gone?.n ?? 0) + 1 })
                setFind(e.target.value)
              }}
              className="h-9 border-transparent bg-muted pl-9 text-base md:text-base"
            />
            {gone && (
              <span key={gone.n} aria-hidden="true" data-motion="dissolve" className="pointer-events-none absolute inset-y-0 left-9 flex items-center truncate">
                {gone.text}
              </span>
            )}
          </div>
          {shown.length > 0 ? (
            <ul aria-label="Notes" className="-m-1 grid max-h-56 overflow-auto p-1 wide:max-h-[calc(100vh-18rem)]">
              {/* A note that comes into the list slides in; the list as it opens does not (transitions.dev, list row enter). */}
              <AnimatePresence initial={false}>
                {shown.map(({ n, b }, k) => {
                  const on = n.id === cur?.id
                  return (
                    // A hairline between two notes, and none at the open one: it is the filled row.
                    <motion.li key={n.id} {...soft("row")} exit={undefined} className={cn("border-t", k === 0 || on || shown[k - 1].n.id === cur?.id ? "border-transparent" : "border-border")}>
                      <button
                        type="button"
                        aria-current={on ? "true" : undefined}
                        onClick={() => open(n.id)}
                        className={cn("grid w-full rounded-lg px-3 py-2 text-left", on ? "bg-muted" : "hover:bg-muted/50")}
                      >
                        <span className="truncate font-semibold">{b.title}</span>
                        <span className={cn(QUIET, "truncate")}>
                          <span className="text-foreground">{when(n.changed)}</span>
                          {b.more && ` ${b.more}`}
                        </span>
                      </button>
                    </motion.li>
                  )
                })}
              </AnimatePresence>
            </ul>
          ) : (
            <p className={QUIET}>{q ? `No note holds “${find.trim()}”.` : "Nothing is written down yet."}</p>
          )}
          <p className={QUIET}>Kept on this computer only. No part of the record, and in no report.</p>
          {book.unread > 0 && (
            <p className={QUIET}>{plural(book.unread, "file")} in the notes folder could not be read. Nothing there was changed.</p>
          )}
        </div>
        <section aria-label="The open note" className="grid min-w-0 content-start gap-3">
          {cur ? (
            <>
              <div className="grid grid-cols-[2rem_minmax(0,1fr)_2rem] items-center gap-2">
                <p className={cn(QUIET, "col-start-2 text-center")}>
                  {changed !== undefined && dateLabel(changed)}
                  {adding ? " · adding the picture" : book.unsaved && !book.said && " · saving"}
                </p>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Delete this note"
                  title="Delete this note"
                  onClick={() => void del()}
                  className="text-muted-foreground"
                >
                  <Trash2 />
                </Button>
              </div>
              <textarea
                id="note-title"
                data-note-text
                aria-label="Title"
                placeholder="Title"
                rows={1}
                value={title}
                // Of lines put in at once the first stays the title: the others go under it.
                onChange={(e) => setPart(0, cut < 0 ? e.target.value : `${e.target.value}\n${under}`)}
                onKeyDown={titleKey}
                onPaste={(e) => paste(e, 0, title.length)}
                className={cn(FIELD, "text-2xl leading-tight font-bold tracking-[-0.01em]")}
              />
              {body.map((p, i) =>
                isPic(p) ? (
                  <Pic key={`${i} ${p.pic}`} name={p.pic} n={(i + 1) / 2} load={book.pic} onRemove={() => takeOut(i, p.pic)} />
                ) : (
                  <textarea
                    key={i}
                    data-part={i}
                    data-note-text
                    id={i === body.length - 1 ? "note-end" : undefined}
                    aria-label={i === 0 ? "Note" : `Note, part ${i / 2 + 1}`}
                    placeholder={body.length === 1 ? "Write here. A picture is pasted or dropped in." : undefined}
                    value={i === 0 ? under : p.text}
                    rows={(i === 0 ? under : p.text).split("\n").length}
                    onChange={(e) => setPart(i, i > 0 ? e.target.value : e.target.value === "" ? title : `${title}\n${e.target.value}`)}
                    onKeyDown={i === 0 ? underKey : undefined}
                    // In the first part the place counts from the title's line on.
                    onPaste={(e) => paste(e, i, e.currentTarget.selectionStart + (i === 0 ? title.length + 1 : 0))}
                    // The last one is the room to write on.
                    className={cn(FIELD, "leading-relaxed", i === body.length - 1 ? "min-h-64" : "min-h-7")}
                  />
                )
              )}
            </>
          ) : (
            <p className={QUIET}>Press New note, and write down what is worth keeping.</p>
          )}
        </section>
      </div>
    </Page>
  )
}
