import { BookOpen, ChartColumn, Circle, ClipboardList, Keyboard, ListChecks, Lock, Music, NotebookPen, PanelLeftClose, PanelLeftOpen, SlidersHorizontal } from "lucide-react"

import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Mark } from "./Mark"
import { NAMES, SCREENS } from "./screens"
import type { Screen } from "./screens"

const ICONS = {
  today: ListChecks,
  week: ChartColumn,
  blocking: Lock,
  music: Music,
  notes: NotebookPen,
  tasks: ClipboardList,
  settings: SlidersHorizontal,
  guide: BookOpen,
}

type Props = {
  screen: Screen
  keys: boolean
  /** Whether the record is being kept. The person it is kept of always sees it. */
  record: "on" | "paused" | "failing" | null
  /** Narrowed to its icons, in a wide window. The names stay for a screen reader and as each icon's title. */
  slim: boolean
  onSlim: () => void
  onKeys: () => void
  /** A screen this computer does not have (Tasks without a firm's CRM). The others keep their numbers. */
  hide?: Screen
}

/** The left rail: the name, the places, the record's mark, and the list of keys. */
export function Rail({ screen, keys, record, slim, onSlim, onKeys, hide }: Props) {
  // In a narrow window the rail lies along the top with its names, slim or not.
  const name = slim ? "wide:sr-only" : undefined
  const said = record === "on" ? "Recording" : record === "paused" ? "Record paused" : "Record not written"
  return (
    <div
      data-slim={slim || undefined}
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-3 wide:sticky wide:top-0 wide:h-screen wide:flex-col wide:flex-nowrap wide:items-stretch wide:overflow-auto wide:border-r wide:border-b-0 wide:py-4",
        slim && "wide:px-2"
      )}
    >
      <p className={cn("flex items-center gap-2 px-2 text-lg font-semibold wide:pb-3", slim && "wide:justify-center")}>
        <Mark className="size-5 shrink-0" />
        <span className={name}>CyberFocus</span>
      </p>
      <nav data-tour="rail" aria-label="Screens" className="flex flex-wrap gap-1 wide:grid">
        {SCREENS.map((s, i) => {
          const Icon = ICONS[s]
          return s === hide ? null : (
            <a
              key={s}
              href={`#${s}`}
              aria-current={s === screen ? "page" : undefined}
              title={slim ? NAMES[s] : undefined}
              className={cn(
                "flex min-h-10 items-center gap-3 rounded-lg border px-2",
                slim && "wide:justify-center",
                s === screen ? "border-foreground font-semibold" : "border-transparent hover:bg-muted"
              )}
            >
              <Icon className="size-5 shrink-0" />
              <span className={name}>{NAMES[s]}</span>
              {keys && !slim && (
                <span aria-hidden="true" className="ml-auto hidden wide:inline">
                  <Kbd>{i + 1}</Kbd>
                </span>
              )}
            </a>
          )
        })}
      </nav>
      {record && (
        <p title={slim ? said : undefined} className={cn("flex items-center gap-2 px-2 text-sm text-muted-foreground wide:pt-2", slim && "wide:justify-center")}>
          <Circle className={cn("size-3 shrink-0", record === "on" && "fill-current")} />
          <span className={name}>{said}</span>
        </p>
      )}
      <div className="ml-auto flex gap-1 wide:mt-auto wide:ml-0 wide:grid wide:border-t wide:pt-3">
        <Button
          variant="ghost"
          size="lg"
          className={cn("hidden justify-start px-2 wide:flex", slim && "wide:justify-center")}
          aria-label={slim ? "Widen the rail" : "Narrow the rail"}
          title={slim ? "Widen the rail" : undefined}
          onClick={onSlim}
        >
          {slim ? <PanelLeftOpen className="size-5" /> : <PanelLeftClose className="size-5" />}
          <span aria-hidden="true" className={name}>
            Narrow
          </span>
          {keys && !slim && (
            <Kbd aria-hidden="true" className="ml-auto">
              S
            </Kbd>
          )}
        </Button>
        <Button variant="ghost" size="lg" className={cn("justify-start px-2", slim && "wide:justify-center")} title={slim ? "Keys" : undefined} onClick={onKeys}>
          <Keyboard className="size-5 shrink-0" />
          <span className={name}>Keys</span>
          {keys && !slim && (
            <Kbd aria-hidden="true" className="ml-auto">
              ?
            </Kbd>
          )}
        </Button>
      </div>
    </div>
  )
}
