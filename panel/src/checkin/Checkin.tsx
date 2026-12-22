import { useState } from "react"
import type { FormEvent, ReactNode } from "react"

import { SILENT, useAsked } from "@/api/program"
import type { Ask, Asked, CheckSet, Status } from "@/api/program"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { clockAt, dayKey, plural } from "@/lib/time"

const QUIET = "text-sm text-muted-foreground"
const FIELD = "rounded-lg border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
const ANSWER_MAX = 500

const errorOf = (data: unknown) => {
  const error = (data as { error?: unknown } | null)?.error
  return typeof error === "string" ? error : "CYBERFOCUS could not do that."
}

type AskProps = { ask: Ask; asked: Asked; os: string; onDone: () => void; onStale?: () => void }

/**
 * The question every half hour of work: what he was doing. The answer goes into the record, a skip nowhere.
 * The field never takes the keys by itself: the question can come up over his typing, and that must not be saved.
 */
export function CheckinAsk({ ask, asked, os, onDone, onStale }: AskProps) {
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState("")
  const send = async (body: { text: string } | { skip: true }) => {
    if (busy) return
    setBusy(true)
    try {
      const a = await ask("/api/checkin", body)
      if (a.ok) return onDone()
      setSaid(errorOf(a.data))
      // Asked no more (409): it was answered in another window, and a fresh look takes the question away.
      if (a.status === 409) onStale?.()
    } catch {
      setSaid(SILENT)
    }
    setBusy(false)
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (text.trim()) void send({ text: text.trim() })
  }
  return (
    <form aria-labelledby="h-checkin" onSubmit={save} className="mb-6 grid max-w-prose gap-2 rounded-lg border border-foreground px-4 py-3">
      <h2 id="h-checkin" className="text-lg font-semibold">
        What were you doing since {clockAt(asked.since)}?
      </h2>
      <textarea
        aria-label="What you were doing"
        rows={2}
        maxLength={ANSWER_MAX}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && save(e)}
        className={`w-full ${FIELD}`}
      />
      {said && <p role="alert">{said}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={!text.trim() || busy}>
          Save
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => void send({ skip: true })}>
          Skip
        </Button>
      </div>
      <p className={QUIET}>
        {asked.shot && "A picture of the screen was kept on this computer. Only you can see it. "}
        {os === "windows" ? "To speak it, press the Windows key and H." : "To speak it, press the microphone key."}
      </p>
    </form>
  )
}

/** The small window the program opens for the question (shot_windows.go): the question, and nothing else. */
export function CheckinWindow({ ask, close = () => window.close() }: { ask: Ask | null; close?: () => void }) {
  const { data } = useAsked<Status>(ask, "/api/now")
  const [done, setDone] = useState(false)
  // Once shown, the question stays with what is typed in it, whatever a later look says.
  const [first, setFirst] = useState<Status | null>(null)
  if (!first && data?.checkin) setFirst(data)
  const shown = first ?? data
  let inside: ReactNode = null
  if (done) inside = <p>Saved. This window can be closed.</p>
  else if (!ask) inside = <p>{SILENT}</p>
  else if (shown && !shown.checkin) inside = <p>Nothing is asked just now. This window can be closed.</p>
  else if (shown?.checkin)
    inside = (
      <CheckinAsk
        ask={ask}
        asked={shown.checkin}
        os={shown.os}
        onDone={() => {
          setDone(true)
          close()
        }}
      />
    )
  return <main className="p-4">{inside}</main>
}

type Kept = { set: CheckSet; shots: { count: number; bytes: number } }
const EVERY = [15, 30, 45, 60, 90, 120]
const KEEP = [7, 14, 30, 90]

/** One day's pictures: the times, and the one picked. They are read from this computer and shown to who sits at it. */
function Shots({ ask, now }: { ask: Ask; now: number }) {
  const [day, setDay] = useState(dayKey(now))
  const { data } = useAsked<{ shots: string[] }>(ask, `/api/shots?day=${day}`)
  const [shown, setShown] = useState<{ name: string; src: string } | null>(null)
  const show = async (name: string) => {
    const a = await ask(`/api/shot?day=${day}&name=${name}`).catch(() => null)
    const pic = a?.ok ? (a.data as { type: string; data: string }) : null
    setShown(pic ? { name, src: `data:${pic.type};base64,${pic.data}` } : null)
  }
  return (
    <div className="grid gap-2">
      <input
        type="date"
        aria-label="The day"
        value={day}
        max={dayKey(now)}
        onChange={(e) => {
          setShown(null)
          if (e.target.value) setDay(e.target.value)
        }}
        className={`w-fit ${FIELD}`}
      />
      {data && data.shots.length === 0 && <p className={QUIET}>No pictures of that day.</p>}
      <div className="flex flex-wrap gap-2">
        {data?.shots.map((name) => (
          <Button key={name} variant="outline" aria-pressed={shown?.name === name} onClick={() => void show(name)}>
            {name.replace("-", ":")}
          </Button>
        ))}
      </div>
      {shown && <img src={shown.src} alt={`The screen on ${day} at ${shown.name.replace("-", ":")}`} className="max-w-full border" />}
    </div>
  )
}

/** The check-in's switches, in Settings. */
export function CheckinSettings({ ask, os, now, Row }: { ask: Ask; os: string; now: number; Row: (p: { name: string; children: ReactNode }) => ReactNode }) {
  const kept = useAsked<Kept>(ask, "/api/checkin")
  const [said, setSaid] = useState("")
  const [open, setOpen] = useState(false)
  const [sure, setSure] = useState(false)
  const k = kept.data
  const send = async (body: { set: CheckSet } | { clear: true }) => {
    try {
      const a = await ask("/api/checkin", body)
      if (a.ok) kept.take(a.data as Kept)
      setSaid(a.ok ? "" : errorOf(a.data))
    } catch {
      setSaid(SILENT)
    }
  }
  const set = (change: Partial<CheckSet>) => k && void send({ set: { ...k.set, ...change } })
  const size = (bytes: number) => (bytes < 1_048_576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1_048_576).toFixed(1)} MB`)
  const pop = os === "windows" ? "A small window" : "A notification"
  return (
    <section aria-labelledby="h-checkin-set">
      <h2 id="h-checkin-set" className="text-lg font-semibold">
        Check-in
      </h2>
      {said && <p role="alert">{said}</p>}
      {k && (
        <dl>
          <Row name="Question">
            <label className="flex items-center gap-3">
              <Checkbox data-motion="toggle" aria-label="Ask what I was doing" checked={k.set.on} onCheckedChange={(on) => set({ on: on === true })} />
              <span>Ask what I was doing, while the record is on and I am at the keys.</span>
            </label>
            <span className="flex flex-wrap items-center gap-3">
              <select aria-label="How often" value={k.set.every} onChange={(e) => set({ every: Number(e.target.value) })} className={`max-w-full ${FIELD}`}>
                {EVERY.map((m) => (
                  <option key={m} value={m}>
                    Every {m} minutes
                  </option>
                ))}
              </select>
              <select aria-label="How it asks" value={k.set.show} onChange={(e) => set({ show: e.target.value as CheckSet["show"] })} className={`max-w-full ${FIELD}`}>
                <option value="quiet">In CYBERFOCUS only</option>
                <option value="window">{pop}</option>
                <option value="sound">{pop} and a sound</option>
              </select>
            </span>
            <span className={QUIET}>
              The answers are part of the record: Week shows them, and they are in the report file. In a block the question waits for its end.
            </span>
          </Row>
          <Row name="Pictures">
            <label className="flex items-center gap-3">
              <Checkbox
                data-motion="toggle"
                aria-label="Keep a picture of the screen with each question"
                checked={k.set.shots}
                onCheckedChange={(on) => set({ shots: on === true })}
              />
              <span>Keep a picture of the screen with each question.</span>
            </label>
            <label className="flex items-center gap-3">
              <select aria-label="How long a picture is kept" value={k.set.keep} onChange={(e) => set({ keep: Number(e.target.value) })} className={`max-w-full ${FIELD}`}>
                {KEEP.map((d) => (
                  <option key={d} value={d}>
                    Kept for {d} days
                  </option>
                ))}
              </select>
            </label>
            <span>
              {k.shots.count ? `${plural(k.shots.count, "picture")} on this computer, ${size(k.shots.bytes)}.` : "No pictures on this computer."}
            </span>
            <span className={QUIET}>
              The pictures stay on this computer. They are in no report and are sent nowhere. None is taken of a private app or a private window.
              {os === "darwin" && " On a Mac they show other apps only once CYBERFOCUS is allowed under Screen Recording in System Settings."}
            </span>
            <span className="flex flex-wrap gap-2">
              <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? "Hide the pictures" : "See the pictures"}
              </Button>
              {sure ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSure(false)
                    setOpen(false)
                    void send({ clear: true })
                  }}
                >
                  Yes, throw all of them away
                </Button>
              ) : (
                <Button variant="outline" disabled={!k.shots.count} onClick={() => setSure(true)}>
                  Throw the pictures away
                </Button>
              )}
            </span>
            {open && <Shots ask={ask} now={now} />}
          </Row>
        </dl>
      )}
    </section>
  )
}
