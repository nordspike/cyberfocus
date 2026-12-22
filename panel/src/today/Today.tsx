import { Play, TriangleAlert } from "lucide-react"

import type { Program } from "@/api/program"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { dateLabel } from "@/lib/time"
import { NowPlaying, PlayBar } from "@/music/Music"
import type { Music } from "@/music/useMusic"
import { Page } from "@/shell/Page"
import { BLOCK_MIN } from "@/state/block"
import { carryLink } from "@/state/carry"
import type { Note } from "@/state/persist"
import type { Action, State } from "@/state/types"

import { ClosedLine } from "./Closed"
import { Lines } from "./Lines"

const NOTES: Record<Exclude<Note, null>, string> = {
  damaged: "The saved lines could not be read. A copy was kept, and the page starts empty.",
  "no-storage": "This browser keeps nothing for this page. Lines last until the tab closes.",
  "not-saved": "The last change could not be saved.",
}

type Props = {
  state: State
  now: number
  note: Note
  music: Music
  program: Program
  extension: string | null
  own: boolean
  dispatch: (a: Action) => void
  onStart: () => void
  notify: (text: string, undo?: () => void) => void
  /** Yesterday had no block: the block offered today is a short one. */
  missed: boolean
}

/** The first screen: what is closed, the day's three lines, the way into a block, and the music's two buttons. */
export function Today({ state, now, note, music, program, extension, own, dispatch, onStart, notify, missed }: Props) {
  const blocks = state.blocks.filter((b) => b.day === state.day)
  return (
    <Page title="Today" aside={dateLabel(now)}>
      {note && (
        <p role="alert" className="flex items-center gap-3 rounded-lg border border-foreground px-4 py-3">
          <TriangleAlert className="size-5 flex-none" />
          {NOTES[note]}
        </p>
      )}
      <ClosedLine program={program} extension={extension} own={own} now={now} carry={music.can ? "" : carryLink(state)} />
      <Lines lines={state.lines} keys={state.keys} dispatch={dispatch} notify={notify} onStart={onStart} />
      {/* The cue, as Atomic Habits stacks it on what he already does. */}
      <section aria-label="Cue" className="grid gap-3 rounded-lg border px-4 py-3">
        <p className="text-lg">After I sit down and open CYBERFOCUS, I start a block.</p>
        {missed && <p>Yesterday was missed. Today's block can be 25 minutes.</p>}
        <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button id="start-block" size="lg" data-motion="press" onClick={onStart}>
            <Play />
            Start a block
            {state.keys && <Kbd aria-hidden="true">B</Kbd>}
          </Button>
          <span className="text-sm text-muted-foreground">
            {blocks.length
              ? `Today: ${blocks.map((b) => `${b.min} min, ${b.end}`).join(" · ")}`
              : `${missed ? 25 : BLOCK_MIN} minutes on one small step.`}
          </span>
        </p>
      </section>
      {music.can && state.music.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <PlayBar music={music} keys={state.keys} />
          <NowPlaying music={music} shimmer />
        </div>
      )}
    </Page>
  )
}
