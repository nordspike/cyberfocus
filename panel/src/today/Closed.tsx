import { Lock, LockOpen, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"

import type { Program, Rule } from "@/api/program"
import { clockAt, plural } from "@/lib/time"

/** "3 sites and 1 app", and whether that is one thing or several. */
export function listed(rule: Rule): { count: string; n: number } {
  const sites = rule.sites.length
  const apps = rule.apps.length
  return { count: [sites && plural(sites, "site"), apps && plural(apps, "app")].filter(Boolean).join(" and "), n: sites + apps }
}

type Props = {
  program: Program
  /** The extension's version in this browser, or null without it. */
  extension: string | null
  /** Deep Focus' own window: it takes no extension, so what counts is whether any browser reports. */
  own: boolean
  now: number
  /** The link that takes a copy opened from disk to the app, or "". */
  carry: string
}

// A line of its own height, so the link is 24 px to press.
const LINK = "inline-block min-h-[24px] underline underline-offset-4"

/** Today's first line: what is closed now and until when, or what a block will close, by the program's word. */
export function ClosedLine({ program, extension, own, now, carry }: Props) {
  const { status, reach } = program
  const line = (icon: ReactNode, title: string, sub: ReactNode, alert = false) => (
    <div className="flex items-center gap-4" role={alert ? "alert" : undefined}>
      {icon}
      <div>
        <p className="text-3xl leading-tight font-semibold">{title}</p>
        <p className="text-muted-foreground">{sub}</p>
      </div>
    </div>
  )
  const open = <LockOpen className="size-8 flex-none" />
  if (reach === "none") {
    return line(
      open,
      "Nothing closes from this page",
      carry ? (
        <>
          This copy was opened from disk.{" "}
          <a href={carry} className={LINK}>
            Open the app with these lines and blocks
          </a>
        </>
      ) : (
        "Sites close when the Deep Focus app serves this page."
      )
    )
  }
  if (reach === "down") {
    return line(
      <TriangleAlert className="size-8 flex-none" />,
      "Deep Focus does not answer",
      "Nothing is closed by it now. Open the Deep Focus app again, then reload this page.",
      true
    )
  }
  if (!status) return line(open, "Deep Focus", "Asking what is closed.")

  const { count, n } = listed(status.rule)
  const closed = status.closed && status.until > now
  const hours = status.rule.from ? `, and every day from ${status.rule.from} to ${status.rule.to}` : ""
  return (
    <div className="grid gap-2">
      {closed
        ? line(
            <Lock className="size-8 flex-none" />,
            `Closed until ${clockAt(status.until)}`,
            `${count || "Nothing on the list"}, ${status.why === "hours" ? "by the daily hours" : "for the block"}.`
          )
        : line(
            open,
            "Nothing is closed now",
            n ? (
              `${count} ${n === 1 ? "closes" : "close"} when a block starts${hours}.`
            ) : (
              <>
                The list is empty, so a block closes nothing.{" "}
                <a href="#blocking" className={LINK}>
                  Add sites
                </a>
              </>
            )
          )}
      {!extension && status.gate !== "proven" && !(own && Object.keys(status.heard).length) && (
        <p className="flex items-center gap-2">
          <TriangleAlert className="size-5 flex-none" />
          <span>
            {own ? "No browser has reported to Deep Focus, so sites stay open." : "This browser has no Deep Focus extension, so sites stay open in it."}{" "}
            <a href="#blocking" className={LINK}>
              Set it up
            </a>
          </span>
        </p>
      )}
    </div>
  )
}
