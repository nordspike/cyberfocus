import { AnimatePresence, motion } from "motion/react"
import { useEffect } from "react"

import { cn } from "cn"

import { Button } from "@/components/ui/button"

export type Notice = { id: number; text: string; undo?: () => void }

type Props = {
  items: Notice[]
  onDone: (id: number) => void
  /** The player is in the corner of a narrow window: the notices go above it, so Undo is not under it. */
  lifted?: boolean
}

function Item({ notice, onDone }: { notice: Notice; onDone: (id: number) => void }) {
  const { id, undo } = notice
  useEffect(() => {
    const timer = window.setTimeout(() => onDone(id), undo ? 10_000 : 6_000)
    return () => window.clearTimeout(timer)
  }, [id, undo, onDone])
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      className="flex min-h-11 items-center gap-3 rounded-lg border border-input bg-background px-4 py-1"
    >
      <span>{notice.text}</span>
      {undo && (
        <Button
          variant="outline"
          className="pointer-events-auto"
          onClick={() => {
            undo()
            onDone(id)
          }}
        >
          Undo
        </Button>
      )}
    </motion.div>
  )
}

/**
 * What just happened, said once at the foot of the window. A notice leaves after 6 seconds, 10 with Undo.
 * Only Undo takes the pointer: a click on the notice itself goes to whatever lies under it.
 */
export function Notices({ items, onDone, lifted = false }: Props) {
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none fixed inset-x-0 z-40 grid justify-items-center gap-2 px-4",
        lifted ? "bottom-[234px] wide:bottom-6" : "bottom-6"
      )}
    >
      <AnimatePresence>
        {items.map((n) => (
          <Item key={n.id} notice={n} onDone={onDone} />
        ))}
      </AnimatePresence>
    </div>
  )
}
