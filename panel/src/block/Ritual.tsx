import { CircleCheck, Play, TriangleAlert } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { FormEvent, KeyboardEvent } from "react"

import type { Ask, Status } from "@/api/program"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { cap as printed } from "@/lib/keys"
import type { Music } from "@/music/useMusic"
import { useOpener } from "@/shell/useOpener"
import { GOAL_MAX, LEN_MAX, LEN_MIN, startBlock } from "@/state/block"
import type { Start } from "@/state/block"

type Props = {
  open: boolean
  /** The first open line of the day, offered as the task. */
  first: string
  /** The length offered: 60 minutes, or 25 after a missed day. */
  len: number
  status: Status | null
  ask: Ask | null
  extension: string | null
  own: boolean
  /** The music, when there is some to play. */
  music: Music | null
  keys: boolean
  /** Starts the block. False when the step is too short to be one. */
  onStart: (goal: string, how: Start) => boolean
  onClose: () => void
}

/** The smallest version of any task, offered as the first two minutes. */
const SMALLEST = "Open it and do the first line"
const QUIET = "text-sm text-muted-foreground"
const FIELD = "h-10 text-base md:text-base"
const ROW = "mt-2 flex flex-wrap gap-2"

const cap = (keys: boolean, key: string) => keys && <Kbd aria-hidden="true">{printed(key)}</Kbd>

/** Whether the listed sites close where he works, in one line. */
function sitesLine(status: Status | null, extension: string | null, own: boolean): { ok: boolean; text: string } | null {
  if (!status) return null
  if (status.gate === "proven") return { ok: true, text: "Sites: closed in every browser." }
  if (status.os === "windows") return { ok: false, text: "Sites: not proven in your browser yet." }
  if (extension || (own && Object.keys(status.heard).length)) return { ok: true, text: "Sites: closed where the extension is." }
  return { ok: false, text: "Sites: no browser has the extension yet." }
}

/** Step 3: the room. The phone, the sites, and the listed apps that run now. */
function Room({ status, ask, extension, own, keys, onStart, onBack }: Pick<Props, "status" | "ask" | "extension" | "own" | "keys"> & { onStart: () => void; onBack: () => void }) {
  const [phone, setPhone] = useState<boolean | null>(null)
  const [apps, setApps] = useState<string[] | null>(null)
  const [said, setSaid] = useState("")
  const go = useRef<HTMLButtonElement>(null)
  useEffect(() => go.current?.focus(), [])
  useEffect(() => {
    let live = true
    void ask?.("/api/running")
      .then((a) => {
        const list = (a.data as { apps?: { label: string; listed: boolean }[] } | null)?.apps ?? []
        if (live) setApps(list.filter((x) => x.listed).map((x) => x.label))
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [ask])
  const closeNow = async () => {
    try {
      const a = await ask?.("/api/running", { close: true })
      const n = (a?.data as { asked?: number } | null)?.asked ?? 0
      setSaid(`Asked ${n} to close. An app that hides in the tray is made to end 10 seconds later.`)
    } catch {
      setSaid("CyberFocus does not answer, so nothing was closed.")
    }
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (!keys || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
    const k = e.key.toLowerCase()
    if (k === "y" || k === "n") setPhone(k === "y")
    else if (k === "c" && apps?.length) void closeNow()
    else return
    e.preventDefault()
  }
  const sites = sitesLine(status, extension, own)
  return (
    <div onKeyDown={onKeyDown} className="grid gap-3">
      <DialogDescription>The room, set for the work.</DialogDescription>
      <div role="group" aria-labelledby="ritual-phone" className="flex flex-wrap items-center gap-2">
        <span id="ritual-phone">Phone out of reach?</span>
        {[true, false].map((yes) => (
          <Button key={String(yes)} variant="outline" size="lg" aria-pressed={phone === yes} className={phone === yes ? "border-foreground font-semibold" : undefined} onClick={() => setPhone(yes)}>
            {yes ? "Yes" : "No"}
            {cap(keys, yes ? "Y" : "N")}
          </Button>
        ))}
      </div>
      {phone === false && <p className={QUIET}>Put it in another room, then press Start.</p>}
      {sites && (
        <p className="flex items-center gap-2">
          {sites.ok ? <CircleCheck className="size-5 flex-none" /> : <TriangleAlert className="size-5 flex-none" />}
          <span>
            {sites.text}{" "}
            {!sites.ok && (
              <a href="#settings" className="inline-block min-h-[24px] underline underline-offset-4">
                Fix
              </a>
            )}
          </span>
        </p>
      )}
      {apps !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <span>{apps.length ? `Running now: ${apps.join(", ")}.` : "No listed app runs now."}</span>
          {apps.length > 0 && (
            <Button variant="outline" size="lg" onClick={() => void closeNow()}>
              Close these now
              {cap(keys, "C")}
            </Button>
          )}
        </div>
      )}
      {said && <p role="status">{said}</p>}
      <div className={ROW}>
        <Button ref={go} size="lg" data-motion="press" onClick={onStart}>
          <Play />
          Start
          {cap(keys, "Enter")}
        </Button>
        <Button variant="outline" size="lg" onClick={onBack}>
          Back
        </Button>
      </div>
    </div>
  )
}

/**
 * The ritual before a block, as Atomic Habits has it: the intention (what, for how long), the first two minutes
 * made easy, and the room set for it. Enter passes from step to step, Escape leaves. What is written here stays on
 * this computer: only whether the ritual was used goes with the block.
 */
function Steps({ first, len: offered, status, ask, extension, own, music, keys, onStart, onClose }: Omit<Props, "open">) {
  const [step, setStep] = useState(1)
  const [goal, setGoal] = useState(first)
  const [len, setLen] = useState(String(offered))
  const [two, setTwo] = useState(SMALLEST)
  const [error, setError] = useState("")
  const goalField = useRef<HTMLInputElement>(null)
  const twoField = useRef<HTMLInputElement>(null)
  // The music the intention brought in. Leaving without a block (Escape, Not now) stops it again.
  const brought = useRef<Music | null>(null)
  useEffect(() => () => brought.current?.stop(), [])
  useEffect(() => {
    if (step !== 2) return
    twoField.current?.focus()
    twoField.current?.select()
  }, [step])
  const minutes = Math.min(LEN_MAX, Math.max(LEN_MIN, Math.round(Number(len)) || offered))
  const intend = (e: FormEvent) => {
    e.preventDefault()
    if (startBlock(goal, 0) === null) {
      setError("Write the step first.")
      goalField.current?.focus()
      return
    }
    // Make it attractive: the music comes in with the intention.
    if (music && !music.playing) {
      music.toggle()
      brought.current = music
    }
    setStep(2)
  }
  const begin = (ritual: boolean) => {
    if (onStart(goal, ritual ? { len: minutes, first: two, ritual } : { len: minutes })) brought.current = null
    else setStep(1)
  }
  if (step === 3) {
    return <Room status={status} ask={ask} extension={extension} own={own} keys={keys} onStart={() => begin(true)} onBack={() => setStep(2)} />
  }
  if (step === 2) {
    return (
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          setStep(3)
        }}
        className="grid gap-2"
      >
        <p className={QUIET}>
          I will {goal.trim()} for {minutes} minutes.
        </p>
        <label htmlFor="ritual-two">The first two minutes:</label>
        <Input id="ritual-two" ref={twoField} value={two} onChange={(e) => setTwo(e.target.value)} maxLength={GOAL_MAX} autoComplete="off" className={FIELD} />
        <DialogDescription>So small it cannot be refused. The rest follows.</DialogDescription>
        <div className={ROW}>
          <Button type="submit" size="lg">
            Next
            {cap(keys, "Enter")}
          </Button>
          <Button type="button" variant="outline" size="lg" onClick={() => setStep(1)}>
            Back
          </Button>
        </div>
      </form>
    )
  }
  return (
    <form noValidate onSubmit={intend} className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="ritual-goal">I will</label>
        <Input
          id="ritual-goal"
          ref={goalField}
          value={goal}
          onChange={(e) => {
            setGoal(e.target.value)
            setError("")
          }}
          maxLength={GOAL_MAX}
          placeholder="Write the three price lines"
          autoComplete="off"
          aria-describedby="ritual-error"
          aria-invalid={error ? true : undefined}
          className={`${FIELD} min-w-48 flex-1 aria-invalid:ring-0`}
        />
        <label htmlFor="ritual-len">for</label>
        <Input id="ritual-len" type="number" min={LEN_MIN} max={LEN_MAX} step={5} value={len} onChange={(e) => setLen(e.target.value)} className={`${FIELD} w-20`} />
        <span>minutes.</span>
      </div>
      <p id="ritual-error" role="alert" className="min-h-5 text-sm">
        {error}
      </p>
      <DialogDescription>{music ? "The music comes in as you go on. " : ""}The first 20 to 30 minutes are the hard part, and they pass.</DialogDescription>
      <div className={ROW}>
        <Button type="submit" size="lg">
          Next
          {cap(keys, "Enter")}
        </Button>
        <Button type="button" variant="outline" size="lg" onClick={onClose}>
          Not now
        </Button>
        <Button type="button" variant="ghost" size="lg" onClick={() => startBlock(goal, 0) ? begin(false) : setError("Write the step first.")}>
          Skip the ritual
        </Button>
      </div>
    </form>
  )
}

/** "Start a block": the ritual in one dialog, three steps by keyboard. */
export function Ritual({ open, onStart, ...rest }: Props) {
  const opener = useOpener()
  // Once a block has started the focus belongs to the block, not to the button under it.
  const started = useRef(false)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && rest.onClose()}>
      <DialogContent
        showCloseButton={false}
        className="text-base sm:max-w-lg"
        onOpenAutoFocus={() => {
          started.current = false
          opener.keep()
        }}
        onCloseAutoFocus={(e) => (started.current ? e.preventDefault() : opener.giveBack(e))}
      >
        <DialogTitle className="flex items-center gap-2 text-lg font-semibold">
          <Play className="size-5" />
          Start a block
        </DialogTitle>
        <Steps
          {...rest}
          onStart={(goal, how) => {
            started.current = onStart(goal, how)
            return started.current
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
