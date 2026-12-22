import type { Ask, Day, Open, Status } from "@/api/program"
import { weekOf } from "@/lib/time"
import type { BlockRecord, Line } from "@/state/types"
import { reportBlock, slug } from "@/week/report"
import type { Report } from "@/week/report"

/** The report as it is saved now: four weeks, this one last, the blocks without words, the lines, and what is open. */
export async function gatherReport(ask: Ask, status: Status, blocks: BlockRecord[], lines: Line[], now: number): Promise<Report> {
  const [from, to] = [weekOf(now, 3)[0], weekOf(now)[6]]
  const [d, o] = await Promise.all([ask(`/api/record/days?from=${from}&to=${to}`), ask("/api/open")])
  if (!d.ok) throw new Error("unread")
  const days = (d.data as { days: Day[] }).days
  const kept = blocks.filter((b) => b.day >= from && b.day <= to).map(reportBlock)
  const { who, os, build } = status
  return { deepFocusReport: 1, who, made: now, os, build, from, to, days, blocks: kept, lines, open: o.ok ? (o.data as Open) : null }
}

/** The file name a report is saved under. */
export const reportName = (r: Report) => `deep-focus-report-${slug(r.who) || "this-computer"}-${r.to}.json`
