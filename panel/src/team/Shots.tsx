import { useState } from "react"

import type { Ask, CheckSet } from "@/api/program"
import { Button } from "@/components/ui/button"

/**
 * Said once on a computer that ran Deep Focus before 22 Dec: its check-in pictures stay on, as they were, while new
 * computers start without them. Either button ends it for good.
 */
export function Shots({ ask, onDone }: { ask: Ask; onDone: () => void }) {
  const [said, setSaid] = useState("")
  const end = async (off: boolean) => {
    try {
      if (off) {
        const now = await ask("/api/checkin")
        const set = (now.data as { set?: CheckSet } | null)?.set
        if (!now.ok || !set || !(await ask("/api/checkin", { set: { ...set, shots: false } })).ok) throw new Error("not off")
      }
      if (!(await ask("/api/checkin", { told: true })).ok) throw new Error("not kept")
      onDone()
    } catch {
      setSaid("That did not reach Deep Focus. Try again, or change it in Settings.")
    }
  }
  return (
    <section aria-labelledby="h-shots" className="mb-6 grid max-w-prose gap-2 rounded-lg border border-foreground px-4 py-3">
      <h2 id="h-shots" className="font-semibold">
        Check-in pictures stay on here
      </h2>
      <p>
        With each check-in question this computer keeps a picture of the screen, as before. New computers start with them off. The pictures
        stay on this computer for you alone, are in no report and are sent nowhere.
      </p>
      {said && <p role="alert">{said}</p>}
      <p className="flex flex-wrap gap-2">
        <Button variant="outline" size="lg" onClick={() => void end(true)}>
          Turn them off
        </Button>
        <Button variant="outline" size="lg" onClick={() => void end(false)}>
          Keep them on
        </Button>
      </p>
    </section>
  )
}
