import { Check } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Kbd } from "@/components/ui/kbd"
import type { Chime } from "@/lib/chime"
import { cap } from "@/lib/keys"
import type { Sound } from "@/shell/useSound"

type Props = {
  /** This week's finished blocks and the days in a row. */
  streak: { week: number; days: number }
  sound: Sound
  chime: Chime
  keys: boolean
  onClose: () => void
}

/** Whether this person asked the system for less motion, read as the screen opens. */
const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true

/**
 * The reward at a block's end, the habit's last step: a chime, a glow over the window, the streak, and a line to
 * say out loud. Nothing is listened to: there is no microphone here.
 */
export function Reward({ streak, sound, chime, keys, onClose }: Props) {
  const [calm] = useState(still)
  useEffect(() => {
    if (sound.on) chime(sound.volume)
    // Once, as the reward opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <>
      {!calm && (
        <div
          data-slot="glow"
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[60] animate-[glow_1.2s_ease-out_forwards] bg-[radial-gradient(circle_at_center,rgb(255_255_255/0.35),transparent_70%)] opacity-0"
        />
      )}
      <Dialog open onOpenChange={(next) => !next && onClose()}>
        <DialogContent
          showCloseButton={false}
          className="text-center text-base sm:max-w-md"
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            document.getElementById("start-block")?.focus()
          }}
        >
          <DialogTitle className="flex items-center justify-center gap-2 text-2xl font-semibold">
            <Check data-motion="check" className="size-6" />
            Block done.
          </DialogTitle>
          {/* The check lands, then the lines come up after it (transitions.dev, success check and texts reveal). */}
          <p data-motion="text" style={{ animationDelay: "150ms" }}>
            Blocks this week: {streak.week} · Days in a row: {streak.days}
          </p>
          <DialogDescription data-motion="text" style={{ animationDelay: "250ms" }} className="text-lg text-foreground">Say it out loud: I did the hard thing. Block done.</DialogDescription>
          <p className="mt-2">
            <Button size="lg" onClick={onClose}>
              Said it
              {keys && <Kbd aria-hidden="true">{cap("Enter")}</Kbd>}
            </Button>
          </p>
        </DialogContent>
      </Dialog>
    </>
  )
}
