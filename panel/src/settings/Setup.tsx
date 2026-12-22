import { Check, CircleCheck, Plus, TriangleAlert } from "lucide-react"
import { useState } from "react"
import type { MouseEvent, ReactNode } from "react"

import { useAsked } from "@/api/program"
import type { Ask, Program, Status } from "@/api/program"
import { Button } from "@/components/ui/button"
import { clockAt } from "@/lib/time"

/** The address only the program answers, for a browser that obeys the gate. */
export const CHECK = "http://check.deepfocus.invalid/"
const QUIET = "text-sm text-muted-foreground"
const CODE = "rounded border px-1 select-all [overflow-wrap:anywhere]"
// A line of its own height, so a link is 24 px to press.
const LINK = "inline-block min-h-[24px] underline underline-offset-4"

type Running = { apps: { name: string; label: string; listed: boolean }[] }

/** One step: done or not, by its mark, and what it says. */
function Step({ done, title, children }: { done: boolean; title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 gap-y-1">
      {done ? <CircleCheck className="mt-0.5 size-5" aria-label="Done" /> : <TriangleAlert className="mt-0.5 size-5" aria-label="To do" />}
      <span className="font-semibold">{title}</span>
      <div className="col-start-2 grid gap-2">{children}</div>
    </li>
  )
}

/** What the gate's word means here, and what is missing. */
function gateSays(s: Status): ReactNode {
  switch (s.gate) {
    case "proven":
      return `Proven: a browser on this computer obeys CyberFocus.${s.gateProven ? ` Checked at ${clockAt(s.gateProven)}.` : ""}`
    case "obeyed":
      return "A browser read CyberFocus' script, but it is not proven yet."
    case "written":
      return "The setting is written, and no browser has read it yet: close your browser and open it again."
    case "other":
      return "This computer uses a proxy script of its own, so CyberFocus cannot close sites through it."
    case "failed":
      return "The setting could not be written. Save diagnostics below and send the file."
    default:
      return "On this computer sites close through the extension."
  }
}

/**
 * "Make blocking work", once: the working hours, the proof that his everyday browser obeys the gate, and the apps
 * to close, picked from those running. The extension is named only while the gate is not proven.
 */
export function Setup({ program, ask }: { program: Program; ask: Ask | null }) {
  const running = useAsked<Running>(ask, "/api/running")
  const [said, setSaid] = useState("")
  const { status } = program
  if (!status) return null
  const { rule } = status
  const proven = status.gate === "proven"
  // The panel's own window goes round the gate: the program opens the check page in the default browser.
  const openCheck = (e: MouseEvent) => {
    if (!ask) return
    e.preventDefault()
    void ask("/api/gate/check", {}).catch(() => {})
  }
  const change = async (make: Parameters<Program["change"]>[0]) => {
    const out = await program.change(make)
    setSaid(typeof out === "string" ? out : "")
    running.again()
  }
  return (
    <section aria-labelledby="h-setup" className="grid gap-3">
      <h2 id="h-setup" className="text-lg font-semibold">
        Make blocking work
      </h2>
      {said && <p role="alert">{said}</p>}
      <ol className="grid gap-4">
        <Step done={rule.from !== ""} title="Working hours">
          {rule.from ? (
            <p>
              Closed every day from {rule.from} to {rule.to}.{" "}
              <a href="#blocking" className={LINK}>
                Change them on Blocking
              </a>
            </p>
          ) : (
            <p>
              <Button variant="outline" size="lg" onClick={() => void change(() => ({ from: "09:00", to: "17:00" }))}>
                Close the list from 09:00 to 17:00 every day
              </Button>
            </p>
          )}
        </Step>
        <Step done={proven} title="Every browser">
          <p>{gateSays(status)}</p>
          {!proven && status.os === "windows" && (
            <p>
              Open{" "}
              <a href={CHECK} target="_blank" rel="noreferrer" className={`${LINK} ${CODE}`} onClick={openCheck}>
                {CHECK}
              </a>{" "}
              in the browser you use every day. This step is ticked the moment it arrives.
            </p>
          )}
          {!proven && (
            <p className={QUIET}>
              If it stays this way, use{" "}
              <a href="#blocking" className={LINK}>
                the extension
              </a>{" "}
              in that browser.
            </p>
          )}
        </Step>
        <Step done={rule.apps.length > 0} title="Apps">
          <p className={QUIET}>Pick what pulls you away. It is asked to quit while the list is closed.</p>
          {running.data && (
            <ul aria-label="Running now" className="flex flex-wrap gap-2">
              {running.data.apps.map((a) => (
                <li key={a.name} className="flex items-center gap-2 rounded-lg border py-1 pr-1 pl-3">
                  <span>{a.label}</span>
                  {a.listed ? (
                    <span className={`flex items-center gap-1 pr-2 ${QUIET}`}>
                      <Check className="size-4" />
                      On the list
                    </span>
                  ) : (
                    <Button variant="ghost" size="sm" aria-label={`Add ${a.label}`} onClick={() => void change((r) => ({ apps: [...r.apps, a.name] }))}>
                      <Plus />
                      Add
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Step>
      </ol>
    </section>
  )
}
