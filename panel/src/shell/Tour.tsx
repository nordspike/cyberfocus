import { Play } from "lucide-react"
import { Dialog as D } from "radix-ui"
import { useLayoutEffect, useState } from "react"
import type { CSSProperties } from "react"

import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"

/** One stop: the part it lights (a selector), its name, and one line on why it is there. */
export type Stop = { at: string; title: string; text: string }

const PAD = 6
const GAP = 12

/** Where a part lies on the screen, brought into view first; null when it is not on the page. */
function boxOf(at: string): CSSProperties | null {
  const el = document.querySelector(at)
  if (!el) return null
  el.scrollIntoView?.({ block: "nearest" })
  const r = el.getBoundingClientRect()
  return { top: r.top - PAD, left: r.left - PAD, width: r.width + 2 * PAD, height: r.height + 2 * PAD }
}

/**
 * The first look around. The page dims, one real part at a time is lit with a line on what it is, and the last stop
 * starts the block. Enter goes on, Escape leaves. A modal dialog: the focus stays in it and a screen reader hears each stop.
 */
export function Tour({ stops, keys, onDone }: { stops: Stop[]; keys: boolean; onDone: (start: boolean) => void }) {
  const [i, setI] = useState(0)
  const [box, setBox] = useState<CSSProperties | null>(null)
  const stop = stops[i]
  const last = i === stops.length - 1
  useLayoutEffect(() => {
    const place = () => setBox(boxOf(stop.at))
    place()
    window.addEventListener("resize", place)
    return () => window.removeEventListener("resize", place)
  }, [stop.at])
  const top = Number(box?.top ?? 0)
  const bottom = top + Number(box?.height ?? 0)
  // The line sits under the part when there is room, over it when not, and never off the screen's side.
  const tip: CSSProperties = {
    left: Math.max(16, Math.min(Number(box?.left ?? 16), window.innerWidth - 352)),
    ...(bottom + 200 < window.innerHeight ? { top: bottom + GAP } : { bottom: window.innerHeight - top + GAP }),
  }
  return (
    <D.Root open onOpenChange={(open) => !open && onDone(false)}>
      <D.Portal>
        <D.Content aria-describedby="tour-text" className="fixed inset-0 z-50 text-base outline-none" onInteractOutside={(e) => e.preventDefault()}>
          <div
            aria-hidden="true"
            className="absolute rounded-xl ring-2 ring-foreground shadow-[0_0_0_200vmax_rgb(0_0_0/0.75)] transition-all duration-300 ease-out motion-reduce:transition-none"
            style={box ?? { top: "50%", left: "50%", width: 0, height: 0 }}
          />
          <div style={tip} className="absolute grid w-[21rem] max-w-[calc(100vw-2rem)] gap-2 rounded-lg border bg-background p-4 shadow-lg">
            <div aria-live="polite" className="grid gap-1">
              <p className="text-sm text-muted-foreground">
                {i + 1} of {stops.length}
              </p>
              <D.Title className="text-lg font-semibold">{stop.title}</D.Title>
              <D.Description id="tour-text">{stop.text}</D.Description>
            </div>
            <div className="mt-1 flex flex-wrap gap-2">
              <Button size="lg" data-motion="press" onClick={() => (last ? onDone(true) : setI(i + 1))}>
                {last && <Play />}
                {last ? "Start the block" : "Next"}
                {keys && <Kbd aria-hidden="true">Enter</Kbd>}
              </Button>
              <D.Close asChild>
                <Button variant="ghost" size="lg">
                  Skip
                  {keys && <Kbd aria-hidden="true">Esc</Kbd>}
                </Button>
              </D.Close>
            </div>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
