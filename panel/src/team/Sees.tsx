import { ChevronDown, ChevronLeft, Save } from "lucide-react"
import { useEffect, useState } from "react"
import type { ReactNode } from "react"

import { SYSTEMS } from "@/api/program"
import type { Ask, Day, Status } from "@/api/program"
import { Button } from "@/components/ui/button"
import type { SaveFile } from "@/lib/file"
import { clockAt, dayKey, dayWords, hm, MIN, plural, pluralOrNo, shortDay, stamp } from "@/lib/time"
import { Page } from "@/shell/Page"
import type { BlockRecord, Line } from "@/state/types"
import type { Report } from "@/week/report"

import { gatherReport, reportName } from "./report"

export { gatherReport, reportName }

/** The button under Week that opens this screen, in place of the week. */
export const SeesButton = ({ title, onOpen }: { title: string; onOpen: () => void }) => (
  <Button variant="outline" size="lg" onClick={onOpen}>
    {title}
  </Button>
)

const H2 = "text-lg font-semibold"
const QUIET = "text-muted-foreground"
const STATES: [string, string][] = [
  ["active", "Active"],
  ["idle", "Idle"],
  ["paused", "Paused"],
  ["asleep", "Asleep"],
  ["off", "Computer off"],
  ["norun", "CyberFocus not running"],
  ["recoff", "Record off"],
]
const LETTERS: Record<string, string> = { a: "active", i: "idle", p: "paused", z: "asleep", o: "off", n: "not running" }

/** One part of the report. All open as the screen opens; a click on its title folds it away (transitions.dev, accordion). */
const Part = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <section aria-labelledby={`s-${id}`}>
    <details open data-motion="accordion">
      <summary className="flex cursor-pointer items-center gap-2">
        <ChevronDown aria-hidden="true" className="size-4" />
        <h2 id={`s-${id}`} className={H2}>
          {title}
        </h2>
      </summary>
      <div className="mt-2 grid gap-2">{children}</div>
    </details>
  </section>
)

const range = (from: string, to: string) => {
  const [a, b] = [dayWords(from), dayWords(to)]
  return `${a.day} ${a.month} to ${b.day} ${b.month}`
}

/** A day's strip as runs: "09:00 to 10:32 active". The minutes of a record that is off are left out, as in Week. */
function runs(day: Day): string[] {
  const out: string[] = []
  const start = new Date(`${day.day}T00:00:00`).getTime()
  for (let i = 0; i < day.strip.length; ) {
    let j = i
    while (j < day.strip.length && day.strip[j] === day.strip[i]) j++
    const what = LETTERS[day.strip[i]]
    if (what) out.push(`${clockAt(start + i * MIN)} to ${clockAt(start + j * MIN)} ${what}`)
    i = j
  }
  return out
}

const recorded = (d: Day) => (d.secs.active ?? 0) + (d.secs.idle ?? 0) + (d.secs.paused ?? 0) > 0

function DayRow({ d }: { d: Day }) {
  const shares = [...d.apps, ...d.sites].map((s) => `${s.name || (s.in ? `Site not known (${s.in})` : "App not known")} ${hm(s.s)}`)
  const strip = runs(d)
  return (
    <li className="grid gap-1 border-b py-2">
      <span className="font-semibold">{shortDay(d.day)}</span>
      <span>{STATES.filter(([k]) => d.secs[k]).map(([k, name]) => `${name} ${hm(d.secs[k])}`).join(" · ")}</span>
      {shares.length > 0 && <span>Apps and sites: {shares.join(" · ")}</span>}
      {d.long.to > d.long.from && <span>Longest unbroken stretch {hm(d.long.to - d.long.from)}</span>}
      {d.gaps.length > 0 && <span>Not running: {d.gaps.map((g) => `${clockAt(g.from * 1000)} to ${clockAt(g.to * 1000)}`).join(", ")}</span>}
      {strip.length > 0 && (
        <span className={QUIET}>
          When, minute by minute: {strip.slice(0, 40).join(", ")}
          {strip.length > 40 && `, and ${strip.length - 40} more`}
        </span>
      )}
    </li>
  )
}

const blockRow = (b: BlockRecord) =>
  [
    `${shortDay(b.day)}, ${clockAt(b.started)}${b.ended ? ` to ${clockAt(b.ended)}` : ""}`,
    hm(b.min * 60),
    `${plural(b.steps, "step")}, ${pluralOrNo(b.breaks, "break")}`,
    b.end,
    b.ritual && "with the ritual",
  ]
    .filter(Boolean)
    .join(" · ")

type Props = { title: string; ask: Ask; status: Status; blocks: BlockRecord[]; lines: Line[]; now: number; save: SaveFile; onBack: () => void }

/**
 * What the employer sees (P0): the report as Save a report makes it now, field by field, in the person's own app,
 * and the file itself. Saved from here, it is this same object. Nothing is sent from this screen.
 */
export function Sees({ title, ask, status, blocks, lines, now, save, onBack }: Props) {
  const [report, setReport] = useState<Report | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let stale = false
    gatherReport(ask, status, blocks, lines, now).then(
      (r) => !stale && setReport(r),
      () => !stale && setFailed(true)
    )
    return () => {
      stale = true
    }
    // Made once, as the screen opens: it shows one report, the one it saves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const firm = status.team?.name
  const days = report?.days.filter(recorded) ?? []
  const said = report?.days.flatMap((d) => d.notes ?? []) ?? []
  return (
    <Page title={title}>
      <p className="max-w-prose">
        {firm ? `${firm} sees` : "Whoever you send it to sees"} only a report that you save and send yourself. This is that report as it
        would be saved now, every field of it. Nothing leaves this computer from here.
      </p>
      <p className="flex flex-wrap gap-2">
        <Button size="lg" disabled={!report} onClick={() => report && save(reportName(report), JSON.stringify(report))}>
          <Save />
          Save this report
        </Button>
        <Button variant="outline" size="lg" onClick={onBack}>
          <ChevronLeft />
          Back to the week
        </Button>
      </p>
      {failed && <p role="alert">The report could not be made: the record could not be read.</p>}
      {report && (
        <>
          <Part id="who" title="Who and which computer">
            <p>
              {report.who || "No name"} · {SYSTEMS[report.os] ?? report.os} · copy {report.build} · made {stamp(report.made)} ·{" "}
              {range(report.from, report.to)}
            </p>
          </Part>
          <Part id="days" title="Days">
            <p className={QUIET}>
              {plural(report.days.length, "day")}, {report.days.length - days.length} with nothing recorded.
            </p>
            <ul className="grid">
              {days.map((d) => (
                <DayRow key={d.day} d={d} />
              ))}
            </ul>
          </Part>
          <Part id="said" title="Check-in answers">
            {said.length === 0 && <p className={QUIET}>None.</p>}
            <ul className="grid gap-1">
              {said.map((n) => (
                <li key={n.at} className="break-words">
                  {shortDay(dayKey(n.at * 1000))} {clockAt(n.from * 1000)} to {clockAt(n.at * 1000)}: {n.text}
                </li>
              ))}
            </ul>
          </Part>
          <Part id="blocks" title="Blocks">
            <p className={QUIET}>
              {report.blocks.length === 0 && "None. "}Numbers only: what was written for a block stays on this computer.
            </p>
            <ul className="grid gap-1">
              {report.blocks.map((b) => (
                <li key={b.started}>{blockRow(b)}</li>
              ))}
            </ul>
          </Part>
          <Part id="lines" title="Lines">
            {report.lines.length === 0 && <p className={QUIET}>None.</p>}
            <ul className="grid gap-1">
              {report.lines.map((l) => (
                <li key={l.id} className="break-words">
                  {l.done ? "Done" : "Open"}: {l.text}
                </li>
              ))}
            </ul>
          </Part>
          <Part id="open" title="Windows open when it is made">
            {report.open ? (
              <>
                <p className={QUIET}>{plural(report.open.programs, "program")} running.</p>
                <ul className="grid gap-1">
                  {report.open.windows.map((w, i) => (
                    <li key={i} className="break-words">
                      {w.app}
                      {w.title && `: ${w.title}`}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className={QUIET}>None: they could not be read.</p>
            )}
          </Part>
          <details>
            <summary className="cursor-pointer">The file itself</summary>
            <pre aria-label="The file itself" className="mt-2 max-h-96 overflow-auto rounded-lg border p-3 text-sm whitespace-pre-wrap break-all">
              {JSON.stringify(report, null, 2)}
            </pre>
          </details>
        </>
      )}
    </Page>
  )
}
