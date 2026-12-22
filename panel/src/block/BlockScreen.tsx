import { Check, Hourglass, Maximize, Pencil } from "lucide-react"
import { motion, useReducedMotion } from "motion/react"
import { memo, useEffect, useRef, useState } from "react"
import type { FormEvent, KeyboardEvent, ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { TextEffect } from "@/components/ui/text-effect"
import { TransitionPanel } from "@/components/ui/transition-panel"
import { cap as printed } from "@/lib/keys"
import { breath, mmss, plural } from "@/lib/time"
import { PlayerFrame } from "@/music/Dock"
import { NowPlaying, PlayBar } from "@/music/Music"
import { useMusic } from "@/music/useMusic"
import type { Music } from "@/music/useMusic"
import { blockMinutes, GOAL_MAX, MORE_MIN } from "@/state/block"
import type { Action, Block, BlockView, Rest, Track } from "@/state/types"

import { rounds, slow, SMALL } from "./rest"
import type { Beat } from "./rest"

type Props = {
  block: Block
  now: number
  keys: boolean
  /** What fills the break. */
  rest: Rest
  /** Where the page is served from, or null for a file on disk, where YouTube refuses to play. */
  origin: string | null
  music: Music | null
  /** Why the list is not closed in this block, or what the program said of it. Empty when all is well. */
  unclosed: string
  dispatch: (a: Action) => void
}
type Go = (view: "work" | "write" | "break" | "end") => void
/** The whole screen: whether this browser has it to give, whether the page has it now, and the way in or back out. */
type Whole = { can: boolean; on: boolean; flip: () => void }

const VIEWS: BlockView[] = ["work", "write", "more", "break", "end"]
const KEYS: Record<string, "write" | "break" | "end"> = { r: "write", b: "break", e: "end" }
/** The two end words, each with its key. Digits, so a word typed into the wrong window cannot end a block. */
const WORDS = [
  { key: "1", end: "clear and quiet", says: "Clear and quiet" },
  { key: "2", end: "wired", says: "Wired" },
] as const
const PANEL = { enter: { opacity: 0, y: 12 }, center: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -12 } }

// The kit splits the step into words that never wrap inside; a pasted link has to.
const BIG = "mt-2 mb-6 text-3xl leading-[1.2] font-semibold [overflow-wrap:anywhere] [&_span]:whitespace-pre-wrap"
const ROW = "flex flex-wrap justify-center gap-2"
const QUIET = "text-muted-foreground"

const RESTS: Rest[] = ["breathe", "rounds", "nsdr"]
const REST_NAME: Record<Rest, string> = { breathe: "Breathe", rounds: "Rounds", nsdr: "NSDR" }
const SLOW_LINE = "In for 4, out for 6. Eyes on the ring or closed. No phone, no messages."
const SPOKEN_LINE = "Sit back or lie down, eyes closed. The voice takes about 11 minutes. No phone, no messages."
const CARE =
  "Sitting or lying down, never in water or at the wheel. Dizzy: stop and breathe as usual. Not with heart trouble, high blood pressure, epilepsy or pregnancy."
/** The spoken rest: Andrew Huberman's NSDR, the link he gave. */
const NSDR: Track = { id: "nsdr", title: "NSDR", kind: "video", ref: "AKGrmY8OSHM" }
const SPOKEN = [NSDR]
const unnamed = () => {}

/** A key's cap beside its button, while the single keys are on, as this keyboard prints it. */
const cap = (keys: boolean, key: string) => keys && <Kbd aria-hidden="true">{printed(key)}</Kbd>

/** What the tab says while a block runs, so the clock can be read from another window. */
export function blockTitle(b: Block, now: number): string {
  if (b.view === "more") return `${b.len} min: one more? · ${b.goal}`
  if (b.view !== "break") return `${blockMinutes(b, now)} min · ${b.goal}`
  const left = (b.breakEnd ?? now) - now
  return left > 0 ? `Break ${mmss(left)}` : "Back to the step"
}

/** Each view takes the focus as it arrives: its field if it has one, its heading if not. */
function useArrive<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  return ref
}

/** Moving digits for the eye, the plain words for a screen reader. Where less motion is asked for, the words alone. */
function Counted({ text, children }: { text: string; children: ReactNode }) {
  const still = useReducedMotion()
  if (still) return text
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="inline-flex items-center gap-[0.35ch] leading-none">
        {children}
      </span>
    </>
  )
}

/** The timer's figures: each one is drawn anew, and rolls in, only when it changes (transitions.dev, spinning counter). */
const Roll = memo(function Roll({ value, pad = 1 }: { value: number; pad?: number }) {
  const digits = String(value).padStart(pad, "0").split("")
  return (
    <span data-motion="roll" className="inline-flex">
      {digits.map((d, i) => (
        <span key={`${digits.length - i}${d}`}>{d}</span>
      ))}
    </span>
  )
})

function Work({ block, now, keys, music, go }: Pick<Props, "block" | "now" | "keys" | "music"> & { go: Go }) {
  const h1 = useArrive<HTMLHeadingElement>()
  const min = blockMinutes(block, now)
  return (
    <>
      <p className={QUIET}>
        <Counted text={`${min} of ${block.len} min`}>
          <Roll value={min} />
          <span>of {block.len} min</span>
        </Counted>
      </p>
      {/* How far the block is, eased on once a minute (transitions.dev, progress bar). */}
      <span aria-hidden="true" data-motion="bar" className="mx-auto mt-2 block h-0.5 w-40 overflow-hidden bg-muted">
        <span className="block h-full bg-foreground" style={{ transform: `scaleX(${Math.min(1, min / block.len)})` }} />
      </span>
      <h1 ref={h1} tabIndex={-1} className={BIG}>
        <TextEffect as="span" per="word" preset="fade">
          {block.goal}
        </TextEffect>
      </h1>
      <div className={ROW}>
        <Button variant="outline" size="lg" onClick={() => go("write")}>
          <Pencil />
          Write the step again
          {cap(keys, "R")}
        </Button>
        <Button variant="outline" size="lg" onClick={() => go("break")}>
          <Hourglass />
          Boring break
          {cap(keys, "B")}
        </Button>
        <Button variant="outline" size="lg" onClick={() => go("end")}>
          <Check />
          End
          {cap(keys, "E")}
        </Button>
      </div>
      {music && (
        <>
          <div className={`mt-4 ${ROW}`}>
            <PlayBar music={music} keys={keys} quiet />
          </div>
          <NowPlaying music={music} className="mt-2" />
        </>
      )}
      <p className={`mt-6 text-sm ${QUIET}`}>
        {min < 30
          ? "The first 20 to 30 minutes are the hard part. They pass if you stay."
          : "Flat is a dip: write the step smaller. Heavy and slow is tiredness: take the break."}
      </p>
    </>
  )
}

/** One slow breath: the ring grows for 3 seconds, holds for 2 and shrinks for 10. The words keep their size. */
function Ring({ words }: { words: string }) {
  return (
    <div aria-hidden="true" className="relative mx-auto mb-6 grid size-36 place-items-center">
      <motion.div
        initial={{ scale: 0.6 }}
        animate={{ scale: [0.6, 1, 1, 0.6] }}
        transition={{ duration: 15, times: [0, 0.2, 1 / 3, 1], ease: "linear" }}
        className="absolute inset-0 rounded-full border-2 border-foreground"
      />
      <span className="relative">{words}</span>
    </div>
  )
}

/** The step written again, or one more step at the mark: the same field, two questions. */
function Write({ block, now, more, go, dispatch }: Pick<Props, "block" | "now" | "dispatch"> & { more: boolean; go: Go }) {
  const field = useArrive<HTMLInputElement>()
  const [text, setText] = useState("")
  const submit = (e: FormEvent) => {
    e.preventDefault()
    dispatch({ t: "block/step", text })
  }
  return (
    <>
      {more ? (
        <h1 className={BIG}>{block.len} minutes. Just one more?</h1>
      ) : (
        <>
          <Ring words={breath(now - (block.writeAt ?? now))} />
          <h1 className="sr-only">Write the step again</h1>
        </>
      )}
      <form noValidate onSubmit={submit}>
        <label htmlFor="block-step" className={QUIET}>
          {more
            ? `One more step, a small one. It adds ${MORE_MIN} minutes.`
            : "Drifted: one slow breath, then the same words. Flat: one notch smaller."}
        </label>
        <Input
          id="block-step"
          ref={field}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={GOAL_MAX}
          placeholder={block.goal}
          autoComplete="off"
          className="mt-2 mb-4 h-10 text-center text-base md:text-base"
        />
        <div className={ROW}>
          <Button type="submit" size="lg">
            {more ? "One more" : "Back to it"}
          </Button>
          {more && (
            <Button type="button" variant="outline" size="lg" onClick={() => go("end")}>
              End the block
            </Button>
          )}
        </div>
      </form>
    </>
  )
}

/** A browser may refuse the whole screen, or to give it back. That is no error here. */
function tryTo(ask: () => Promise<void> | void) {
  try {
    void Promise.resolve(ask()).catch(() => {})
  } catch {
    // Refused: the button stays, to ask again.
  }
}

/**
 * The whole screen for the break, where the browser gives it: asked for as the break starts, given back as it ends.
 * A browser gives it only at a press of his own, so after a reload a button and F ask again.
 */
function useWholeScreen(wanted: boolean): Whole {
  const can = typeof document.documentElement.requestFullscreen === "function"
  const [on, setOn] = useState(() => document.fullscreenElement != null)
  useEffect(() => {
    const look = () => setOn(document.fullscreenElement != null)
    document.addEventListener("fullscreenchange", look)
    return () => document.removeEventListener("fullscreenchange", look)
  }, [])
  useEffect(() => {
    if (!wanted || !can) return
    tryTo(() => document.documentElement.requestFullscreen())
    return () => {
      if (document.fullscreenElement) tryTo(() => document.exitFullscreen())
    }
  }, [wanted, can])
  const flip = () =>
    tryTo(() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()))
  return { can, on, flip }
}

/** The break's ring: it grows on the way in and shrinks on the way out, at the pace of the word in it. */
function Breath({ beat }: { beat: Beat }) {
  return (
    <div aria-hidden="true" data-slot="breath" className="relative mx-auto mb-4 grid size-[min(17rem,50vmin)] place-items-center">
      <motion.div
        initial={{ scale: SMALL }}
        animate={{ scale: beat.size }}
        transition={{ duration: beat.over, ease: "easeInOut" }}
        className="absolute inset-0 rounded-full border-2 border-foreground"
      />
      <span className="relative grid">
        <span className="text-2xl font-semibold">{beat.say}</span>
        <span className={QUIET}>{beat.count}</span>
      </span>
    </div>
  )
}

/** The spoken rest, in a player of its own that lives as long as this view: it starts with it and goes with it. */
function Spoken({ origin }: { origin: string }) {
  const { music, frame } = useMusic(SPOKEN, origin, unnamed, true)
  const { play, src, turn, loaded } = music
  useEffect(() => play(NSDR.id), [play])
  return (
    <>
      {src && (
        <div className="mx-auto mb-4 h-56 w-[min(26rem,100%)] overflow-hidden rounded-lg border grayscale">
          <PlayerFrame title="NSDR player" src={src} turn={turn} frame={frame} onLoad={loaded} />
        </div>
      )}
      <NowPlaying music={music} className="mb-2" />
    </>
  )
}

function Break({ block, now, keys, rest, origin, music, whole, go, dispatch }: Omit<Props, "unclosed"> & { whole: Whole; go: Go }) {
  const h1 = useArrive<HTMLHeadingElement>()
  const left = (block.breakEnd ?? now) - now
  const seconds = Math.max(0, Math.ceil(left / 1000))
  // The rest starts over whenever the break's clock is set: at its start, at another length, at another rest.
  const [plan, setPlan] = useState({ end: block.breakEnd, from: now })
  if (plan.end !== block.breakEnd) setPlan({ end: block.breakEnd, from: now })
  // The spoken rest needs YouTube: in a page opened from disk the break breathes instead.
  const kind: Rest = rest === "nsdr" && origin === null ? "breathe" : rest
  const beat = kind === "rounds" ? rounds(now - plan.from, (plan.end ?? plan.from) - plan.from) : slow(now - plan.from)
  // While the voice speaks the music waits: two players never sound at once.
  const tunes = kind === "nsdr" ? null : music
  const askWhole = whole.can && !whole.on
  return (
    <>
      <p className={QUIET}>Boring break</p>
      <h1 ref={h1} tabIndex={-1} className={BIG}>
        {left > 0 ? (
          <Counted text={mmss(left)}>
            <span className="inline-flex items-center">
              <Roll value={Math.floor(seconds / 60)} />:
              <Roll value={seconds % 60} pad={2} />
            </span>
          </Counted>
        ) : (
          "Back to the step"
        )}
      </h1>
      {kind === "nsdr" && origin !== null ? <Spoken origin={origin} /> : <Breath beat={beat} />}
      <p>{kind === "nsdr" ? SPOKEN_LINE : beat.note || SLOW_LINE}</p>
      {kind === "rounds" && <p className={`mt-1 text-sm ${QUIET}`}>{CARE}</p>}
      <div role="group" aria-label="Rest" className={`mt-6 ${ROW}`}>
        {RESTS.filter((r) => r !== "nsdr" || origin !== null).map((r) => (
          <Button
            key={r}
            variant={r === kind ? "outline" : "ghost"}
            size="lg"
            aria-pressed={r === kind}
            className={r === kind ? "border-foreground font-semibold" : undefined}
            onClick={() => dispatch({ t: "rest", rest: r })}
          >
            {REST_NAME[r]}
          </Button>
        ))}
      </div>
      <div className={`mt-3 ${ROW}`}>
        <Button size="lg" onClick={() => go("work")}>
          Back to the step
          {cap(keys, "Esc")}
        </Button>
        <Button variant="outline" size="lg" onClick={() => dispatch({ t: "block/break", min: 2 })}>
          2 minutes
        </Button>
        <Button variant="outline" size="lg" onClick={() => dispatch({ t: "block/break", min: 10 })}>
          10 minutes
        </Button>
      </div>
      {(tunes || askWhole) && (
        <div className={`mt-3 ${ROW}`}>
          {tunes && <PlayBar music={tunes} keys={keys} quiet />}
          {askWhole && (
            <Button variant="ghost" size="lg" onClick={whole.flip}>
              <Maximize />
              Full screen
              {cap(keys, "F")}
            </Button>
          )}
        </div>
      )}
      {tunes && <NowPlaying music={tunes} className="mt-2" />}
    </>
  )
}

function End({ block, now, keys, go, dispatch }: Pick<Props, "block" | "now" | "keys" | "dispatch"> & { go: Go }) {
  const h1 = useArrive<HTMLHeadingElement>()
  return (
    <>
      <p className={QUIET}>{plural(blockMinutes(block, now), "minute")} on it</p>
      <h1 ref={h1} tabIndex={-1} className={BIG}>
        How is your head?
      </h1>
      <div className={ROW}>
        {WORDS.map(({ key, end, says }) => (
          <Button key={key} variant="outline" size="lg" onClick={() => dispatch({ t: "block/stop", end })}>
            {says}
            {cap(keys, key)}
          </Button>
        ))}
        <Button variant="outline" size="lg" onClick={() => go("work")}>
          Not done yet
          {cap(keys, "Esc")}
        </Button>
      </div>
      <p className={`mt-6 text-sm ${QUIET}`}>Tired but clear: the block went deep. Wired: it stayed shallow.</p>
    </>
  )
}

/**
 * The block: the whole window on one small step. Five views pass into each other;
 * Escape steps back to the work, and nothing but an end word closes it.
 * The break takes the whole screen, and fills it with slow breaths, rounds of them, or the spoken rest.
 */
export function BlockScreen({ block, now, keys, rest, origin, music, unclosed, dispatch }: Props) {
  const go: Go = (view) => dispatch({ t: "block/view", view })
  const resting = block.view === "break"
  const whole = useWholeScreen(resting)
  // While the voice of the spoken rest is on, M and N wait.
  const voice = resting && rest === "nsdr" && origin !== null
  const onKeyDown = (e: KeyboardEvent) => {
    if (!keys || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
    if (block.view === "end") {
      const word = WORDS.find((w) => w.key === e.key)
      if (word) {
        e.preventDefault()
        dispatch({ t: "block/stop", end: word.end })
      }
      return
    }
    if (block.view !== "work" && !resting) return
    const letter = e.key.toLowerCase()
    if (music && !voice && (letter === "m" || letter === "n")) {
      e.preventDefault()
      if (letter === "m") music.toggle()
      else music.next()
      return
    }
    if (resting) {
      if (letter === "f" && whole.can) {
        e.preventDefault()
        whole.flip()
      }
      return
    }
    const view = KEYS[letter]
    if (!view) return
    // Without this the letter itself would land in the field the write view opens on.
    e.preventDefault()
    go(view)
  }
  const shared = { block, now, go, dispatch }
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-0 left-0 grid h-full w-full max-w-none translate-x-0 translate-y-0 place-items-center overflow-y-auto rounded-none p-6 text-base ring-0 data-open:zoom-in-100 sm:max-w-none"
        onKeyDown={onKeyDown}
        onEscapeKeyDown={(e) => {
          e.preventDefault()
          if (block.view === "write" || block.view === "break" || block.view === "end") go("work")
        }}
        onInteractOutside={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          document.getElementById("start-block")?.focus()
        }}
      >
        <DialogTitle className="sr-only">Block</DialogTitle>
        {unclosed && (
          <p role="alert" className="absolute inset-x-0 top-4 px-6 text-center text-sm">
            {unclosed}
          </p>
        )}
        {/* The block rises into view as it starts (transitions.dev, panel reveal). */}
        <div data-motion="reveal" className="w-[min(44rem,100%)]">
          <TransitionPanel
            activeIndex={VIEWS.indexOf(block.view)}
            variants={PANEL}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="text-center"
          >
            <Work block={block} now={now} keys={keys} music={music} go={go} />
            <Write {...shared} more={false} />
            <Write {...shared} more />
            <Break {...shared} keys={keys} rest={rest} origin={origin} music={music} whole={whole} />
            <End {...shared} keys={keys} />
          </TransitionPanel>
        </div>
      </DialogContent>
    </Dialog>
  )
}
