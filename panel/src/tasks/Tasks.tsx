import { RefreshCw } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useState } from "react"
import type { FormEvent } from "react"

import { cn } from "cn"

import { SILENT, useAsked } from "@/api/program"
import type { Ask, Reach } from "@/api/program"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { soft } from "@/lib/motion"
import { cleanText, dayKey, dayStart, plural, shortDay, stamp } from "@/lib/time"
import { Absent, Page } from "@/shell/Page"
import { LINE_MAX, LINES_MAX } from "@/state/reduce"
import type { Action, Line } from "@/state/types"

import { Task } from "./Task"
import type { OneTask } from "./Task"

type Task = { id: string; title: string; due: number; who: string }
/**
 * The CRM's open tasks as the program gives them: the chosen person's, the nearest date first. Times are Unix ms.
 * `who` is a person's id, "all", or "" while nobody was picked. `said` is why the CRM gave nothing, when it did not.
 */
export type TaskList = { on: boolean; who: string; tasks: Task[]; people: { id: string; name: string }[]; at: number; said: string; home: string }

type Props = {
  ask: Ask | null
  reach: Reach
  lines: Line[]
  now: number
  dispatch: (a: Action) => void
  notify: (text: string) => void
}

const QUIET = "text-sm text-muted-foreground"
const ROW = "flex min-h-11 w-full items-center gap-3 rounded-lg border border-input px-3 py-2 text-left"

/** When a task is due, in a word or two. */
function due(at: number, now: number): string {
  if (!at) return ""
  const days = Math.round((dayStart(dayKey(at)) - dayStart(dayKey(now))) / 86_400_000)
  if (days < 0) return `${plural(-days, "day")} late`
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : shortDay(dayKey(at))
}

/**
 * The CRM's open tasks. The key that fetches them is asked for once and kept by the program, which alone talks to the CRM.
 * A click opens a task: there its steps are ticked, it is ticked done, and notes go under it, all of it kept in the CRM.
 */
export function Tasks({ ask, reach, lines, now, dispatch, notify }: Props) {
  const { data, take } = useAsked<TaskList>(ask, "/api/tasks")
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  // The key cannot be read back from anywhere, so it is forgotten at a second click only.
  const [sure, setSure] = useState(false)
  const [open, setOpen] = useState<OneTask | null>(null)

  const send = (body: unknown) => {
    if (!ask || busy) return
    setBusy(true)
    setSure(false)
    ask("/api/tasks", body)
      .then((a) => {
        const error = (a.data as { error?: unknown } | null)?.error
        if (a.ok) take(a.data as TaskList)
        else notify(typeof error === "string" ? error : "CYBERFOCUS could not do that.")
      })
      .catch(() => notify(SILENT))
      .finally(() => setBusy(false))
  }
  const show = (id: string) => {
    if (!ask || busy) return
    setBusy(true)
    ask("/api/task", { id })
      .then((a) => {
        const error = (a.data as { error?: unknown } | null)?.error
        if (a.ok) setOpen(a.data as OneTask)
        else notify(typeof error === "string" ? error : "CYBERFOCUS could not do that.")
      })
      .catch(() => notify(SILENT))
      .finally(() => setBusy(false))
  }
  const connect = (e: FormEvent) => {
    e.preventDefault()
    if (!key.trim()) return
    send({ key: key.trim() })
    setKey("")
  }

  if (!data) {
    return (
      <Page title="Tasks">
        <Absent reach={reach === "up" ? "wait" : reach} what="task list" />
      </Page>
    )
  }
  const form = (
    <form onSubmit={connect} className="flex flex-wrap gap-2">
      {/* Hidden as it is typed, and yet no password field: a browser offers to save those, and the key is the program's to keep. */}
      <Input
        type="text"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-1p-ignore
        data-lpignore="true"
        aria-label="CRM key"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder="Paste your CRM key"
        className="h-10 max-w-xs text-base [-webkit-text-security:disc] placeholder:[-webkit-text-security:none] md:text-base"
      />
      <Button type="submit" size="lg" disabled={!key.trim() || busy}>
        Connect
      </Button>
    </form>
  )
  if (!data.on) {
    return (
      <Page title="Tasks">
        <p className="max-w-prose text-muted-foreground">
          Your open tasks from the CRM at {data.home} show here. Paste your CRM key once: it is kept on this computer and goes to
          the CRM only.
        </p>
        {form}
      </Page>
    )
  }

  const chosen = data.who || "all"
  const full = lines.length >= LINES_MAX
  const onToday = new Set(lines.map((l) => l.text))
  if (open && ask) {
    return (
      <Page title="Tasks">
        <Task
          task={open}
          ask={ask}
          when={due(open.due, now)}
          today={onToday.has(cleanText(open.title, LINE_MAX)) ? "there" : full ? "full" : "free"}
          onTask={setOpen}
          onToday={() => dispatch({ t: "line/add", text: open.title })}
          onBack={() => {
            setOpen(null)
            // What was ticked done has left the list.
            send({})
          }}
          notify={notify}
        />
      </Page>
    )
  }
  return (
    <Page title="Tasks" aside={data.tasks.length > 0 && plural(data.tasks.length, "open task")}>
      {data.people.length > 0 && (
        <div role="group" aria-label="Whose tasks" className="flex flex-wrap items-center gap-2">
          {[...data.people, { id: "all", name: "Everyone" }].map((p, i) => (
            <Button
              key={p.id}
              variant={chosen === p.id ? "default" : "outline"}
              size="lg"
              aria-pressed={chosen === p.id}
              onClick={() => chosen !== p.id && send({ who: p.id })}
            >
              {p.name || `Person ${i + 1}`}
            </Button>
          ))}
          {data.people.some((p) => !p.name) && <span className={QUIET}>The key may not read the CRM's people, so they have no names here.</span>}
        </div>
      )}
      {data.said && (
        <p role="alert" className="rounded-lg border border-foreground px-4 py-3">
          {data.said}
        </p>
      )}
      {/* A key the CRM does not take: another can be pasted in its place. */}
      {data.said.startsWith("The CRM refused the key") && form}
      {data.tasks.length > 0 ? (
        <div className="grid gap-2">
          <p className={QUIET}>A click opens a task: its steps, its notes, and the tick when it is done.</p>
          {/* A task ticked done leaves its row to the side as the list comes back (transitions.dev, list row exit). */}
          <ul aria-label="Open tasks" className="grid gap-1">
            <AnimatePresence initial={false}>
              {data.tasks.map((t) => {
                const there = onToday.has(cleanText(t.title, LINE_MAX))
                const when = there ? "On Today" : due(t.due, now)
                const inner = (
                  <>
                    <span className="min-w-0 flex-1 break-words">{t.title}</span>
                    <span className={cn("flex-none text-sm", when.endsWith("late") ? "font-semibold" : "text-muted-foreground")}>{when}</span>
                  </>
                )
                return (
                  <motion.li key={t.id} {...soft("row")}>
                    <button type="button" className={cn(ROW, "hover:bg-muted")} onClick={() => show(t.id)}>
                      {inner}
                    </button>
                  </motion.li>
                )
              })}
            </AnimatePresence>
          </ul>
        </div>
      ) : (
        !data.said && <p className="text-muted-foreground">No open tasks.</p>
      )}
      <p className={cn(QUIET, "flex flex-wrap items-center gap-x-4 gap-y-2")}>
        <span>{data.at ? `From ${data.home}, ${stamp(data.at)}.` : `From ${data.home}.`}</span>
        <Button variant="outline" disabled={busy} onClick={() => send({ fresh: true })}>
          <RefreshCw />
          Refresh
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => (sure ? send({ key: "" }) : setSure(true))}>
          {sure ? "Forget the key on this computer" : "Disconnect"}
        </Button>
      </p>
    </Page>
  )
}
