import { Circle } from "lucide-react"
import { useState } from "react"

import type { Program } from "@/api/program"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"

import { Mark } from "./Mark"

/**
 * The first run on a computer: who sits at it, and what the program keeps of the work done on it.
 * It is said once and in full, before anything is kept, and it does not go away by itself.
 */
export function Welcome({ program }: { program: Program }) {
  const { status, send } = program
  const [name, setName] = useState("")
  const [said, setSaid] = useState("")
  const [busy, setBusy] = useState(false)
  if (!status?.fresh) return null
  // The record first: the first run is over only once what was chosen holds.
  const start = async (record: boolean) => {
    setBusy(true)
    const on = record ? await send("/api/record/state", { on: true }) : null
    const out = typeof on === "string" ? on : await send("/api/who", { name: name.trim() })
    setSaid(typeof out === "string" ? out : "")
    setBusy(false)
  }
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="text-base sm:max-w-lg"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogTitle className="flex items-center gap-2 text-lg font-semibold">
          <Mark className="size-5" />
          Deep Focus on this computer
        </DialogTitle>
        <p>It closes the sites and apps on your list while a block runs, so the hour goes to one step.</p>
        <p>
          It keeps a record of this computer: the app in front, the site and the window's title, and when the computer sits
          idle. Never the keys you press, never what is on a page, never a private window.
        </p>
        <p>You see all of it under Week, and can pause it there. The rail says "Recording" for as long as it runs.</p>
        <p className="text-muted-foreground">
          {status.os === "windows"
            ? "It opens when you sign in to Windows, and it updates itself from signed releases. Settings shows both."
            : "It starts at login only when you switch that on in Settings."}
        </p>
        <div className="grid gap-1">
          <label htmlFor="who">Your name</label>
          <Input
            id="who"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            autoComplete="off"
            className="h-10 text-base md:text-base"
          />
        </div>
        {said && <p role="alert">{said}</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="lg" disabled={busy} onClick={() => void start(true)}>
            <Circle className="fill-current" />
            Start with the record
          </Button>
          <Button variant="outline" size="lg" disabled={busy} onClick={() => void start(false)}>
            Start without it
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
