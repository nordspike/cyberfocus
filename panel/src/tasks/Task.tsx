import { ArrowLeft, Check, Plus, RotateCcw } from "lucide-react"
import { useState } from "react"
import type { FormEvent, ReactNode } from "react"

import { cn } from "cn"

import { SILENT } from "@/api/program"
import type { Ask } from "@/api/program"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"

/** One task as the program read it from the CRM just now. `body` is the CRM's own text (markdown), `mine` says it can be changed here. */
export type OneTask = { id: string; title: string; due: number; who: string; done: boolean; mine: boolean; body: string }

type Props = {
  task: OneTask
  ask: Ask
  /** When it is due, in a word or two. */
  when: string
  /** "there" when it is on Today's lines already, "full" when they take no more. */
  today: "free" | "there" | "full"
  onTask: (t: OneTask) => void
  onToday: () => void
  onBack: () => void
  notify: (text: string) => void
}

// A step is a numbered or a loose point; its box, when it has one, may come back from the CRM with "\" before the brackets.
const STEP = /^(\s*)(?:[-*+]|\d{1,3}[.)])\s+(?:\\?\[([ xX])\\?\](?:\s+|$))?([^\n]*)$/
const HEAD = /^#{1,6}\s+([^\n]*)$/
const NOTES = "## Notes"
const NOTE_MAX = 4000
const QUIET = "text-sm text-muted-foreground"

/** A line's words: what stands between two ** is bold, and a "\" that only guards a sign is left out. */
function words(text: string): ReactNode[] {
  return text.split("**").map((part, i) => {
    const plain = part.replace(/\\([\\#*_[\].()-])/g, "$1")
    return i % 2 === 1 ? <strong key={i}>{plain}</strong> : plain
  })
}

/** Some lines of the task's text. `from` is the first one's place in the whole text, which a tick names. */
function Text({ lines, from, can, onTick }: { lines: string[]; from: number; can: boolean; onTick?: (line: number, was: string, on: boolean) => void }) {
  return (
    <div className="grid gap-2">
      {lines.map((line, i) => {
        const n = from + i
        if (!line.trim()) return null
        const head = HEAD.exec(line)
        if (head) return <h3 key={n} className="mt-3 text-lg font-semibold [overflow-wrap:anywhere]">{words(head[1])}</h3>
        // Under Notes a point is a point: only the task's own steps are ticked.
        const step = onTick ? STEP.exec(line) : null
        if (!step || !onTick) return <p key={n} className="max-w-prose [overflow-wrap:anywhere]">{words(line)}</p>
        const on = step[2] !== undefined && step[2] !== " "
        return (
          <div key={n} className="flex items-start gap-3" style={{ marginLeft: `${Math.min(step[1].length, 8) * 0.5}rem` }}>
            <Checkbox data-motion="tick" id={`step-${n}`} checked={on} disabled={!can} onCheckedChange={(to) => onTick(n, line, to === true)} />
            <label htmlFor={`step-${n}`} className={cn("min-w-0 max-w-prose flex-1 pt-0.5 [overflow-wrap:anywhere]", on && "text-muted-foreground line-through")}>
              {words(step[3])}
            </label>
          </div>
        )
      })}
    </div>
  )
}

/**
 * One task, opened: its text with the steps as tick boxes, the tick that says it is done, and the notes under it.
 * Every change goes to the CRM through the program and comes back as the CRM has it, so what shows is never a guess.
 */
export function Task({ task, ask, when, today, onTask, onToday, onBack, notify }: Props) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState("")
  const lines = task.body.split("\n")
  const cut = lines.findIndex((l) => l.trim() === NOTES)
  const above = cut < 0 ? lines : lines.slice(0, cut)
  const below = cut < 0 ? [] : lines.slice(cut + 1)

  const change = (what: { tick: { line: number; was: string; on: boolean } } | { done: boolean } | { note: string }) => {
    if (busy) return
    setBusy(true)
    ask("/api/task", { id: task.id, ...what })
      .then((a) => {
        if (a.ok) {
          onTask(a.data as OneTask)
          if ("note" in what) setNote("")
          return
        }
        const error = (a.data as { error?: unknown } | null)?.error
        notify(typeof error === "string" ? error : "CyberFocus could not do that.")
        // The CRM's text is no longer the one shown here: it is read again.
        if (a.status === 409 && "tick" in what) return ask("/api/task", { id: task.id }).then((b) => void (b.ok && onTask(b.data as OneTask)))
      })
      .catch(() => notify(SILENT))
      .finally(() => setBusy(false))
  }
  const tick = (line: number, was: string, on: boolean) => change({ tick: { line, was, on } })
  const add = (e: FormEvent) => {
    e.preventDefault()
    if (note.trim()) change({ note: note.trim() })
  }

  return (
    <div className="grid gap-5">
      <div>
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft />
          All tasks
        </Button>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="min-w-0 text-2xl font-semibold [overflow-wrap:anywhere]">{task.title}</h2>
        <span className={cn("text-sm", when.endsWith("late") && !task.done ? "font-semibold" : "text-muted-foreground")}>{task.done ? "Done" : when}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {task.mine && (
          <Button size="lg" variant={task.done ? "outline" : "default"} disabled={busy} onClick={() => change({ done: !task.done })}>
            {task.done ? <RotateCcw /> : <Check />}
            {task.done ? "Open it again" : "Mark done"}
          </Button>
        )}
        {today === "free" ? (
          <Button size="lg" variant="outline" onClick={onToday}>
            <Plus />
            Put on Today
          </Button>
        ) : (
          <span className={QUIET}>{today === "there" ? "On Today" : "Today's three lines are full."}</span>
        )}
      </div>
      {!task.mine && <p className={QUIET}>To read only: it is not assigned to the name picked under Whose tasks.</p>}
      <Text lines={above} from={0} can={task.mine} onTick={tick} />
      {(task.mine || below.some((l) => l.trim())) && (
        <section aria-labelledby="task-notes" className="grid gap-3 border-t border-input pt-4">
          <h3 id="task-notes" className="text-lg font-semibold">
            Notes
          </h3>
          {task.mine && (
            <form onSubmit={add} className="grid max-w-prose gap-2">
              <textarea
                aria-label="A note under this task"
                rows={3}
                maxLength={NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && add(e)}
                placeholder="What you did, found or need. It is kept in the CRM under this task."
                className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
              <div>
                <Button type="submit" variant="outline" disabled={!note.trim() || busy}>
                  Add the note
                </Button>
              </div>
            </form>
          )}
          <Text lines={below} from={cut + 1} can={false} />
        </section>
      )}
    </div>
  )
}
