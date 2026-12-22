import { ChevronLeft, ChevronRight, Circle, FolderOpen, Pause, Play, Save } from "lucide-react"
import { cn } from "cn"
import { useCallback, useEffect, useRef, useState } from "react"

import { SYSTEMS } from "@/api/program"
import type { Ask, Day, Program, Span } from "@/api/program"
import { Button, buttonVariants } from "@/components/ui/button"
import { readText } from "@/lib/file"
import type { SaveFile } from "@/lib/file"
import { clockAt, dayKey, dayStart, dayWords, hm, MIN, plural, pluralOrNo, shortDay, stamp as when, weekOf } from "@/lib/time"
import { Absent, Page } from "@/shell/Page"
import type { BlockRecord, Line } from "@/state/types"

import { gatherReport, reportName, Sees, SeesButton } from "@/team/Sees"

import { blankDay, readReport } from "./report"
import type { Report } from "./report"

const H2 = "text-lg font-semibold"
const QUIET = "text-sm text-muted-foreground"
const ROWS = 12

/** Where a block lies, in milliseconds. A block filed before blocks had an end is taken by its minutes. */
const span = (b: BlockRecord) => ({ from: b.started, to: b.ended ?? b.started + b.min * MIN })

/** The minutes of a day that lay in a block: [from, length], counted from its midnight. */
function blockRuns(day: Day, blocks: BlockRecord[]): [number, number][] {
  const start = dayStart(day.day)
  const end = start + day.strip.length * MIN
  return blocks.flatMap((b) => {
    const s = span(b)
    const from = Math.max(s.from, start)
    const to = Math.min(s.to, end)
    return to > from ? [[Math.round((from - start) / MIN), Math.round((to - from) / MIN)] as [number, number]] : []
  })
}

/** One day from midnight to midnight: active time in the text's colour, idle in grey, and blocks as a line above. */
function Strip({ day, blocks }: { day: Day; blocks: BlockRecord[] }) {
  const runs: [string, number, number][] = []
  for (let i = 0; i < day.strip.length; i++) {
    const state = day.strip[i]
    if (state !== "a" && state !== "i") continue
    const last = runs[runs.length - 1]
    if (last && last[0] === state && last[1] + last[2] === i) last[2] += 1
    else runs.push([state, i, 1])
  }
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${day.strip.length} 12`}
      preserveAspectRatio="none"
      className="h-4 w-full border-b"
    >
      {blockRuns(day, blocks).map(([x, w]) => (
        <rect key={`b${x}`} data-state="block" x={x} y={0} width={w} height={2} className="fill-foreground" />
      ))}
      {runs.map(([state, x, w]) => (
        <rect
          key={x}
          data-state={state}
          x={x}
          y={4}
          width={w}
          height={8}
          className={state === "a" ? "fill-foreground" : "fill-input"}
        />
      ))}
    </svg>
  )
}

/** Where the time went: every app but the browsers, and the browsers' time by site. */
function rows(days: Day[]): [string, number][] {
  const sum = new Map<string, number>()
  const add = (name: string, s: number) => sum.set(name, (sum.get(name) ?? 0) + s)
  for (const d of days) {
    for (const a of d.apps) if (!a.browser) add(a.name || "App not known", a.s)
    for (const s of d.sites) add(s.name || `Site not known (${s.in})`, s.s)
  }
  const all = [...sum].sort((a, b) => b[1] - a[1])
  const rest = all.slice(ROWS).reduce((n, r) => n + r[1], 0)
  return rest ? [...all.slice(0, ROWS), ["Everything else", rest]] : all
}

const secs = (days: Day[], state: string) => days.reduce((n, d) => n + (d.secs[state] ?? 0), 0)
const inBlocks = (keys: string[], blocks: BlockRecord[]) =>
  blocks.filter((b) => keys.includes(b.day)).reduce((n, b) => n + b.min * 60, 0)
const fromTo = (s: Span) => `${dayWords(dayKey(s.from * 1000)).weekday} ${clockAt(s.from * 1000)} to ${clockAt(s.to * 1000)}`

function weekLabel(keys: string[]): string {
  const a = dayWords(keys[0])
  const b = dayWords(keys[6])
  return `${a.day}${a.month === b.month ? "" : ` ${a.month}`} to ${b.day} ${b.month}`
}

const ALERT = "rounded-lg border border-foreground px-4 py-3"

function RecordSwitch({ program, now }: { program: Program; now: number }) {
  const { status, send } = program
  // What the program said when it did not make the last change.
  const [said, setSaid] = useState("")
  if (!status) return null
  const { on, paused, fail } = status.record
  const set = (body: object) => void send("/api/record/state", body).then((out) => setSaid(typeof out === "string" ? out : ""))
  return (
    <div className="grid gap-2">
      {(said || fail) && (
        <p role="alert" className={ALERT}>
          {said || "The last line of the record could not be written. Check that the disk has room."}
        </p>
      )}
      {!on ? (
        <>
          <p>
            The record is off. Switched on, it notes which app and which site is in front, minute by minute, and when the computer
            sits idle. It stays in a folder on this computer and nothing is sent anywhere.
          </p>
          <p>
            <Button size="lg" onClick={() => set({ on: true })}>
              <Circle className="fill-current" />
              Switch the record on
            </Button>
          </p>
        </>
      ) : (
        <p className="flex flex-wrap items-center gap-2">
          {paused > now ? (
            <>
              <span className="mr-2">Paused until {clockAt(paused)}.</span>
              <Button variant="outline" size="lg" onClick={() => set({ resume: true })}>
                <Play />
                Resume
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="lg" onClick={() => set({ pause: 15 })}>
                <Pause />
                Pause 15 min
              </Button>
              <Button variant="outline" size="lg" onClick={() => set({ pause: 60 })}>
                <Pause />
                Pause 1 hour
              </Button>
            </>
          )}
          <Button variant="ghost" size="lg" onClick={() => set({ on: false })}>
            Switch the record off
          </Button>
        </p>
      )}
    </div>
  )
}

const NOT_ONE = "That file is not a CYBERFOCUS report."
const BLOCK_ROW = (b: BlockRecord) =>
  [`${shortDay(b.day)}, ${clockAt(b.started)}`, hm(b.min * 60), `${plural(b.steps, "step")}, ${pluralOrNo(b.breaks, "break")}`, b.end, b.goal]
    .filter(Boolean)
    .join(" · ")

type Props = {
  program: Program
  ask: Ask | null
  blocks: BlockRecord[]
  lines: Line[]
  now: number
  save: SaveFile
  /** Somebody else's weeks, opened from a file: shown in place of this computer's. */
  report: Report | null
  onReport: (report: Report | null) => void
}

/** Where the hours went: a week of days as strips, the totals, the apps and sites the time went to, and the blocks. */
export function Week({ program, ask, blocks: own, lines, now, save, report, onReport }: Props) {
  const { status, reach } = program
  const [back, setBack] = useState(0)
  // The week as the program gave it: no days when it could not read them.
  const [got, setGot] = useState<{ week: string; days: Day[] | null } | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [seeing, setSeeing] = useState(false)
  // What went wrong with the last report, saved or opened.
  const [note, setNote] = useState("")
  const picker = useRef<HTMLInputElement>(null)
  // A report's weeks end with the week it was made in.
  const keys = weekOf(report ? dayStart(report.to) + 720 * MIN : now, back)
  const from = keys[0]
  const to = keys[6]
  const blocks = report ? report.blocks : own

  const show = useCallback(
    (next: Report | null) => {
      setBack(0)
      setPicked(null)
      onReport(next)
    },
    [onReport]
  )
  const openFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return
      const next = file.size > 5_000_000 ? null : readReport(await readText(file).catch(() => ""))
      setNote(next ? "" : NOT_ONE)
      if (next) show(next)
    },
    [show]
  )
  // A report dropped anywhere on the page is opened. Without this the browser would leave the panel for the file.
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault()
    const drop = (e: DragEvent) => {
      e.preventDefault()
      void openFile(e.dataTransfer?.files?.[0])
    }
    window.addEventListener("dragover", over)
    window.addEventListener("drop", drop)
    return () => {
      window.removeEventListener("dragover", over)
      window.removeEventListener("drop", drop)
    }
  }, [openFile])

  // Four weeks, this one last, with the blocks, the lines and what is open now.
  const saveReport = async () => {
    if (!ask || !status) return
    try {
      const made = await gatherReport(ask, status, own, lines, now)
      save(reportName(made), JSON.stringify(made))
      setNote("")
    } catch {
      setNote("The report was not made: the record could not be read.")
    }
  }

  // Asked again when the record is switched or paused, and as the minutes pass.
  const stamp = status ? `${status.record.on}-${status.record.paused}-${Math.floor(status.now / MIN)}` : ""
  useEffect(() => {
    if (!ask || !stamp || report) return
    let stale = false
    const read = (days: Day[] | null) => !stale && setGot({ week: from, days })
    ask(`/api/record/days?from=${from}&to=${to}`).then(
      (a) => read(a.ok ? (a.data as { days: Day[] }).days : null),
      () => read(null)
    )
    return () => {
      stale = true
    }
  }, [ask, from, to, stamp, report])

  if (!status || reach === "down") {
    return (
      <Page title="Week">
        <Absent reach={reach} what="record" />
      </Page>
    )
  }
  const sees = `What ${status.team?.name ?? "your employer"} sees`
  if (seeing && ask) return <Sees title={sees} ask={ask} status={status} blocks={own} lines={lines} now={now} save={save} onBack={() => setSeeing(false)} />
  const days = report
    ? keys.map((k) => report.days.find((d) => d.day === k) ?? blankDay(k))
    : got?.week === from
      ? got.days
      : null
  const unread = !report && got?.week === from && !days
  const weekBlocks = blocks.filter((b) => keys.includes(b.day) && (!picked || b.day === picked)).sort((a, b) => a.started - b.started)
  const shown = days?.filter((d) => !picked || d.day === picked) ?? []
  const list = rows(shown)
  const most = list[0]?.[1] ?? 0
  const long = shown.reduce<Span>((best, d) => (d.long.to - d.long.from > best.to - best.from ? d.long : best), { from: 0, to: 0 })
  const gaps = shown.flatMap((d) => d.gaps)
  const notes = shown.flatMap((d) => d.notes ?? [])
  const any = days?.some((d) => (d.secs.active ?? 0) + (d.secs.idle ?? 0) > 0) ?? false
  const turn = (by: number) => {
    setBack(back + by)
    setPicked(null)
  }
  const totals: [string, number][] = [
    ["Active", secs(days ?? [], "active")],
    ["In blocks", inBlocks(keys, blocks)],
    ["Idle", secs(days ?? [], "idle")],
  ]
  const full = (key: string) => {
    const w = dayWords(key)
    return `${w.weekday} ${w.day} ${w.month}`
  }
  return (
    <Page title="Week">
      {report ? (
        <section aria-label="Report" className={`grid gap-2 ${ALERT}`}>
          <p>
            <strong>{report.who || "No name"}</strong>, {SYSTEMS[report.os] ?? (report.os || "system not known")}. Made {when(report.made)}.
          </p>
          <p className={QUIET}>
            This is a file that was opened, not this computer.
            {report.open &&
              ` ${plural(report.open.windows.length, "window")}, ${plural(report.open.programs, "program")} were open when it was made.`}
          </p>
          <p>
            <Button
              variant="outline"
              size="lg"
              onClick={() => {
                show(null)
                picker.current?.focus()
              }}
            >
              Back to this computer
            </Button>
          </p>
        </section>
      ) : (
        <RecordSwitch program={program} now={now} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="icon-lg"
          aria-label="Earlier week"
          disabled={report !== null && from <= report.from}
          onClick={() => turn(1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="outline"
          size="icon-lg"
          aria-label="Later week"
          disabled={back === 0}
          onClick={() => turn(-1)}
        >
          <ChevronRight />
        </Button>
        <p className="mr-auto ml-2 font-semibold">{weekLabel(keys)}</p>
        {!report && (
          <Button variant="outline" size="lg" onClick={() => void saveReport()}>
            <Save />
            Save a report
          </Button>
        )}
        {!report && <SeesButton title={sees} onOpen={() => setSeeing(true)} />}
        <label className={cn(buttonVariants({ variant: "outline", size: "lg" }), "cursor-pointer focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50")}>
          <FolderOpen />
          Open a report
          <input
            ref={picker}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(e) => {
              void openFile(e.target.files?.[0])
              e.target.value = ""
            }}
          />
        </label>
      </div>
      {note && (
        <p role="alert" className={ALERT}>
          {note}
        </p>
      )}
      {unread && (
        <p role="alert" className={ALERT}>
          The record could not be read.
        </p>
      )}
      {days && !any && <p className="text-muted-foreground">Nothing is recorded in this week.</p>}
      {days && any && (
        <>
          <dl className="flex flex-wrap gap-x-10 gap-y-2">
            {totals.map(([name, s]) => (
              <div key={name}>
                <dt className={QUIET}>{name}</dt>
                <dd className="text-3xl leading-tight font-semibold">{hm(s)}</dd>
              </div>
            ))}
          </dl>
          <section aria-labelledby="h-days">
            <h2 id="h-days" className="sr-only">
              Days
            </h2>
            <ul aria-labelledby="h-days" className="grid gap-1">
              {days.map((d) => {
                const w = dayWords(d.day)
                const active = d.secs.active ?? 0
                return (
                  <li key={d.day}>
                    <button
                      type="button"
                      aria-pressed={picked === d.day}
                      aria-label={`${full(d.day)}: active ${hm(active)}, idle ${hm(d.secs.idle ?? 0)}, in blocks ${hm(inBlocks([d.day], blocks))}`}
                      onClick={() => setPicked(picked === d.day ? null : d.day)}
                      className="grid min-h-10 w-full grid-cols-[4rem_minmax(0,1fr)_4rem] items-center gap-3 rounded-lg border border-transparent px-2 text-left hover:bg-muted aria-pressed:border-foreground"
                    >
                      <span>
                        {w.weekday.slice(0, 3)} {w.day}
                      </span>
                      <Strip day={d} blocks={blocks} />
                      <span className="text-right">{hm(active)}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
            <p aria-hidden="true" className={`grid grid-cols-[4rem_minmax(0,1fr)_4rem] gap-3 px-2 ${QUIET}`}>
              <span />
              <span className="flex justify-between">
                {["00", "06", "12", "18", "24"].map((h) => (
                  <span key={h}>{h}</span>
                ))}
              </span>
            </p>
            <p className={`mt-1 px-2 ${QUIET}`}>The full bar is active, the grey one is idle, the line above is a block. Press a day for that day alone.</p>
          </section>
          <section aria-labelledby="h-went">
            <h2 id="h-went" className={H2}>
              Where it went
            </h2>
            <p className={`mb-2 ${QUIET}`}>{picked ? full(picked) : "The whole week"}</p>
            {/* The bars grow in, again for each day picked (transitions.dev, card resize). */}
            <ul key={picked ?? "week"} aria-labelledby="h-went" className="grid gap-1">
              {list.map(([name, s]) => (
                <li key={name} className="grid grid-cols-[minmax(0,14rem)_minmax(0,1fr)_4rem] items-center gap-3">
                  <span className="truncate">{name}</span>
                  <span aria-hidden="true" data-motion="grow" className="h-2 bg-foreground" style={{ width: `${most ? (s / most) * 100 : 0}%` }} />
                  <span className="text-right">{hm(s)}</span>
                </li>
              ))}
            </ul>
            {long.to > long.from && (
              <p className="mt-3">
                Longest unbroken stretch: {hm(long.to - long.from)}, {fromTo(long)}.
              </p>
            )}
            {gaps.slice(0, 5).map((g) => (
              <p key={g.from} className="text-muted-foreground">
                CYBERFOCUS was not running: {fromTo(g)}.
              </p>
            ))}
          </section>
        </>
      )}
      {notes.length > 0 && (
        <section aria-labelledby="h-said">
          <h2 id="h-said" className={H2}>
            What was said
          </h2>
          <ul aria-labelledby="h-said" className="grid gap-1">
            {notes.map((n) => (
              <li key={n.at} className="grid gap-x-3 border-b py-1 wide:grid-cols-[13rem_minmax(0,1fr)]">
                <span className="text-muted-foreground">
                  {shortDay(dayKey(n.at * 1000))} {clockAt(n.from * 1000)} to {clockAt(n.at * 1000)}
                </span>
                <span className="min-w-0 break-words">{n.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {weekBlocks.length > 0 && (
        <section aria-labelledby="h-blocks">
          <h2 id="h-blocks" className={H2}>
            Blocks
          </h2>
          <ul aria-labelledby="h-blocks" className="grid gap-1">
            {weekBlocks.map((b) => (
              <li key={b.started} className="border-b py-1">
                {BLOCK_ROW(b)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {report && report.lines.length > 0 && (
        <section aria-labelledby="h-lines">
          <h2 id="h-lines" className={H2}>
            Lines
          </h2>
          <ul aria-labelledby="h-lines" className="grid gap-1">
            {report.lines.map((l) => (
              <li key={l.id} className={`border-b py-1 ${l.done ? "text-muted-foreground" : ""}`}>
                {l.done ? "Done" : "Open"}: {l.text}
              </li>
            ))}
          </ul>
        </section>
      )}
      {report?.open && report.open.windows.length > 0 && (
        <section aria-labelledby="h-open">
          <h2 id="h-open" className={H2}>
            Open when it was made
          </h2>
          <ul aria-labelledby="h-open" className="grid gap-x-8 wide:grid-cols-2">
            {report.open.windows.map((w, i) => (
              <li key={i} className="flex gap-3 border-b py-1">
                <span className="w-36 shrink-0 truncate font-semibold">{w.app}</span>
                {w.title && <span className="truncate text-muted-foreground">{w.title}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className={QUIET}>
        The record cannot see window titles on a Mac, private windows, or a browser without the extension. A site's address is kept
        without what follows the question mark.
      </p>
    </Page>
  )
}
