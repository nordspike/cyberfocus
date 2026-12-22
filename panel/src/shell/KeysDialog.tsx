import { Keyboard } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Kbd } from "@/components/ui/kbd"
import { cap } from "@/lib/keys"

import { useOpener } from "./useOpener"

const ROWS: [what: string, keys: string[]][] = [
  ["Today, Week, Blocking, Music, Notes, Tasks, Settings, Guide", ["1", "2", "3", "4", "5", "6", "7", "8"]],
  ["Write a line, or in the open note", ["L"]],
  ["Start a block", ["B"]],
  ["In a block: write again, break, end", ["R", "B", "E"]],
  ["In a block: back to the step", ["Esc"]],
  ["At the end: clear and quiet, wired", ["1", "2"]],
  ["In a break: full screen, or back out of it", ["F"]],
  ["Music: play or pause, next track", ["M", "N"]],
  ["Narrow or widen the rail", ["S"]],
  ["This list", ["?"]],
]

type Props = { open: boolean; onClose: () => void; keys: boolean; onKeys: (on: boolean) => void }

export function KeysDialog({ open, onClose, keys, onKeys }: Props) {
  const opener = useOpener()
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="text-base"
        onOpenAutoFocus={opener.keep}
        onCloseAutoFocus={opener.giveBack}
      >
        <DialogTitle className="flex items-center gap-2 text-lg font-semibold">
          <Keyboard className="size-5" />
          Keys
        </DialogTitle>
        <dl>
          {ROWS.map(([what, list]) => (
            <div key={what} className="flex items-center justify-between gap-4 border-b py-2">
              <dt>{what}</dt>
              <dd className="flex flex-wrap justify-end gap-1">
                {list.map((k) => (
                  <Kbd key={k}>{cap(k)}</Kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
        <div className="flex items-center gap-3">
          <Checkbox id="keys-on" checked={keys} onCheckedChange={(on) => onKeys(on === true)} />
          <label htmlFor="keys-on">Single keys</label>
        </div>
        <p className="text-sm text-muted-foreground">Everything you can drag also has Move buttons.</p>
        <Button size="lg" onClick={onClose}>
          Close
        </Button>
      </DialogContent>
    </Dialog>
  )
}
