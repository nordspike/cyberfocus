import { AnimatePresence, motion, MotionConfig } from "motion/react"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"

import { realAsk, SILENT, useProgram } from "@/api/program"
import type { Ask } from "@/api/program"
import { BlockScreen, blockTitle } from "@/block/BlockScreen"
import { CheckinAsk } from "@/checkin/Checkin"
import { Reward } from "@/block/Reward"
import { Ritual } from "@/block/Ritual"
import { Blocking } from "@/blocking/Blocking"
import { Guide } from "@/guide/Guide"
import { chime as realChime } from "@/lib/chime"
import type { Chime } from "@/lib/chime"
import { saveFile as realSave } from "@/lib/file"
import { wallpaper as realWallpaper } from "@/lib/wallpaper"
import type { Wallpaper } from "@/lib/wallpaper"
import type { SaveFile } from "@/lib/file"
import { soft } from "@/lib/motion"
import { MIN, plural, pluralOrNo } from "@/lib/time"
import { Dock } from "@/music/Dock"
import { MusicSection } from "@/music/Music"
import { useMusic } from "@/music/useMusic"
import { Notes } from "@/notes/Notes"
import { useNotebook } from "@/notes/useNotebook"
import { KeysDialog } from "@/shell/KeysDialog"
import { Notices } from "@/shell/Notices"
import type { Notice } from "@/shell/Notices"
import { Rail } from "@/shell/Rail"
import { useSlim } from "@/shell/useSlim"
import { useSound } from "@/shell/useSound"
import { NAMES, screenOf, SCREENS } from "@/shell/screens"
import type { Screen } from "@/shell/screens"
import { Tour } from "@/shell/Tour"
import type { Stop } from "@/shell/Tour"
import { Welcome } from "@/shell/Welcome"
import { Settings } from "@/settings/Settings"
import { BLOCK_MIN, finishBlock, startBlock } from "@/state/block"
import type { Start } from "@/state/block"
import { counts, missedYesterday, streak } from "@/state/streak"
import { carryLink } from "@/state/carry"
import type { Carried } from "@/state/carry"
import type { Action, Line, State } from "@/state/types"
import { useStore } from "@/state/useStore"
import { Tasks } from "@/tasks/Tasks"
import { FirmNotice } from "@/team/Notice"
import { Shots } from "@/team/Shots"
import { Today } from "@/today/Today"
import type { Report } from "@/week/report"
import { Week } from "@/week/Week"

export type AppProps = {
  /** The browser's storage, or null for none. Tests pass their own. */
  storage?: Storage | null
  /** The clock. Tests pass their own. */
  clock?: () => number
  /** Where the page is served from, or null for a file on disk, where YouTube refuses to play. Tests pass their own. */
  origin?: string | null
  /** What became of the lines an old copy handed over, when it did. */
  carried?: Carried
  /** The program on this computer, or null when it does not serve this page. Tests pass their own. */
  ask?: Ask | null
  /** The version of the CyberFocus extension in this browser, or null without it. Tests pass their own. */
  extension?: string | null
  /** CyberFocus' own window: no browser, so it takes no extension. Tests pass their own. */
  own?: boolean
  /** Hands a file to the browser to keep. Tests pass their own. */
  saveFile?: SaveFile
  /** Makes the wallpaper and hands it over as a file. Tests pass their own. */
  wallpaper?: Wallpaper
  /** Loads the page anew. Tests pass their own. */
  reload?: () => void
  /** Plays the chime at a block's end. Tests pass their own. */
  chime?: Chime
  /** This window's own storage, which a reload keeps and a new window starts without. Tests pass their own. */
  session?: Storage | null
}

const pageReload = () => window.location.reload()

const CARRIED: Record<Exclude<Carried, null>, string> = {
  taken: "The lines and blocks from the old copy are here.",
  kept: "The app already holds lines or blocks, so nothing was taken from the old copy.",
  unread: "The old copy's lines could not be read, so nothing was taken.",
  moved: "The lines and blocks CyberFocus kept on this computer are here.",
}

/** The first look around Today, after the first run or from the Guide. The last stop starts the block. */
const STOPS: Stop[] = [
  { at: "[data-tour=closed]", title: "What closes", text: "Your distracting sites and apps. They close while a block runs. Blocking holds the list." },
  { at: "[data-tour=lines]", title: "Today's steps", text: "Three at most. A block works on the first open one." },
  { at: "[data-tour=rail]", title: "Every screen", text: "Week shows where your hours went. Each screen has its number key." },
  { at: "#start-block", title: "Start", text: "One step, one block. CyberFocus starts one each time it opens: Settings turns that off." },
]
const OPENED = "cyberfocus.opened"

/** The step a block takes without asking: the first open line, or deep work when no line is fit to be one. */
const quickGoal = (lines: Line[], now: number) => {
  const line = lines.find((l) => !l.done)?.text ?? ""
  return startBlock(line, now) ? line : "Deep work"
}

const pageSession = () => {
  try {
    return window.sessionStorage
  } catch {
    return null // No storage: no window is an opening, so nothing starts by itself.
  }
}

const pageOrigin = () => (window.location.protocol === "file:" ? null : window.location.origin)
// The program serves its panel at this one address. Anywhere else there is nobody to ask.
export const pageAsk = () => (window.location.hostname === "127.0.0.1" ? realAsk : null)
// The program opens its own window with this mark in the address (window.go).
const pageOwn = () => new URLSearchParams(window.location.search).has("window")
// The extension writes its version on the page before the page's own code runs.
const pageExtension = () => document.documentElement.dataset.deepFocusExtension ?? null

const inField = (el: EventTarget | null) =>
  el instanceof HTMLElement && el.closest("input, textarea, select, [contenteditable]") !== null
// Enter opens a block from the page itself, never from a control that has its own use for it.
const onControl = (el: EventTarget | null) =>
  el instanceof HTMLElement && el.closest("button, a, input, textarea, select, [contenteditable], [role]") !== null

export function App({
  storage,
  clock,
  origin = pageOrigin(),
  carried = null,
  ask = pageAsk(),
  extension = pageExtension(),
  own = pageOwn(),
  saveFile = realSave,
  wallpaper = realWallpaper,
  reload = pageReload,
  chime = realChime,
  session = pageSession(),
}: AppProps) {
  const keep = useCallback((s: State) => void ask?.("/api/state", { state: s }, true).catch(() => {}), [ask])
  const { state, now, note, filedOnLoad, dispatch } = useStore(storage, clock, keep)
  const program = useProgram(ask)
  const [slim, flipSlim] = useSlim(storage)
  const [sound, setSound] = useSound(storage)
  // The reward waits on screen after a block finished with an end word.
  const [reward, setReward] = useState(false)
  const notebook = useNotebook(ask)
  // Where he is, and how many moves were made: a move takes the focus to the new screen's title, arriving does not.
  // `left` when the screen came from one further down the rail: it slides in from that side.
  const [at, setAt] = useState<{ screen: Screen; moves: number; left?: boolean }>(() => ({ screen: screenOf(window.location.hash), moves: 0 }))
  const { screen } = at
  const go = useCallback((to: Screen) => {
    setAt((was) => (was.screen === to ? was : { screen: to, moves: was.moves + 1, left: SCREENS.indexOf(to) < SCREENS.indexOf(was.screen) }))
    // Kept in the address, so a reload or a bookmark comes back to the same place.
    if (screenOf(window.location.hash) !== to) window.location.hash = `#${to}`
  }, [])
  useLayoutEffect(() => {
    if (at.moves) document.querySelector<HTMLElement>("main h1")?.focus()
  }, [at])
  const heard = useCallback(
    (id: string, title: string) => dispatch({ t: "music/name", id, title, heard: true }),
    [dispatch]
  )
  const { music, frame } = useMusic(state.music, origin, heard)
  const hasMusic = music.can && state.music.length > 0
  // A link or a bookmark ending in #block goes straight to the question, unless a block is running.
  const [open, setOpen] = useState<null | "start" | "keys">(() =>
    window.location.hash === "#block" && !state.block ? "start" : null
  )
  const [notices, setNotices] = useState<Notice[]>([])
  const lastNotice = useRef(0)

  const notify = useCallback((text: string, undo?: () => void) => {
    lastNotice.current += 1
    const id = lastNotice.current
    setNotices((list) => [...list, { id, text, undo }])
  }, [])
  const dismiss = useCallback((id: number) => setNotices((list) => list.filter((n) => n.id !== id)), [])

  // Somebody else's weeks, opened from a file: Week shows them in place of this computer's until they are put away.
  const [report, setReport] = useState<Report | null>(null)
  // A firm's notice comes before anything else, the first run next, and neither over a block. Tasks only with the firm's CRM.
  const team = program.status?.team
  const noticing = team?.acked === false && state.block === null
  const noTasks = team !== undefined && !team.tasks
  const greeting = program.status?.fresh === true && state.block === null && !noticing
  // The tour follows the first run, and comes again from the Guide.
  const [touring, setTouring] = useState(false)
  const tour = touring && state.block === null && !greeting && !noticing

  // An update puts a newer copy of the program behind this page. Its panel is loaded once no block is running
  // and every word of a note has reached the program.
  const build = program.status?.build ?? ""
  const loaded = useRef("")
  const inBlock = state.block !== null
  const unsaved = notebook.unsaved
  useEffect(() => {
    if (!build) return
    if (!loaded.current) loaded.current = build
    if (loaded.current === build || inBlock || unsaved) return
    loaded.current = build
    reload()
  }, [build, inBlock, unsaved, reload])

  // Single keys: never inside a field, never with Cmd, Ctrl or Alt, never over a dialog or a block.
  const idle = open === null && state.block === null && !greeting && !reward && !noticing && !tour
  const { toggle, next, hush, back } = music
  useEffect(() => {
    if (!state.keys || !idle) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || inField(e.target)) return
      const letter = e.key.toLowerCase()
      if (hasMusic && (letter === "m" || letter === "n")) {
        e.preventDefault()
        if (letter === "m") toggle()
        else next()
        return
      }
      // L goes to the line field, while there is room for a line, and on Notes to the end of the open note.
      const line = letter === "l" ? (document.getElementById("line-new") ?? document.getElementById("note-end")) : null
      if (line) {
        e.preventDefault()
        line.focus()
        if (line instanceof HTMLTextAreaElement) line.setSelectionRange(line.value.length, line.value.length)
        return
      }
      const place = SCREENS[["1", "2", "3", "4", "5", "6", "7", "8"].indexOf(e.key)]
      if (place && !(place === "tasks" && noTasks)) {
        e.preventDefault()
        go(place)
        return
      }
      if (letter === "s") {
        e.preventDefault()
        flipSlim()
        return
      }
      const which = e.key === "?" ? "keys" : letter === "b" || (e.key === "Enter" && screen === "today" && !onControl(e.target)) ? "start" : null
      if (!which) return
      // Without this the letter itself would land in the field the dialog opens on.
      e.preventDefault()
      setOpen(which)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [state.keys, idle, hasMusic, toggle, next, go, flipSlim, screen, noTasks])

  // The boring break has no audio: quiet at its start, back at its end.
  const onBreak = state.block?.view === "break"
  useEffect(() => {
    if (onBreak) return back
  }, [onBreak, back])
  // Quiet once more when the spoken rest begins: he may have brought the music back in the break before picking it.
  const voice = onBreak && state.rest === "nsdr" && origin !== null
  useEffect(() => {
    if (onBreak) hush()
  }, [onBreak, voice, hush])

  const told = useRef(false)
  useEffect(() => {
    if (!carried || told.current) return
    told.current = true
    notify(CARRIED[carried])
  }, [carried, notify])

  useEffect(() => {
    const onHash = () => {
      go(screenOf(window.location.hash))
      if (idle && window.location.hash === "#block") setOpen("start")
    }
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [idle, go])

  useEffect(() => {
    // Every title ends the same way: the program tells its own window by it (record.go).
    document.title = `${state.block ? blockTitle(state.block, now) : NAMES[screen]} · CyberFocus`
  }, [state.block, now, screen])

  // The program closes the sites, so it is told the block's end and its step, and told again when either changes.
  // The end is the length mark: "one more" moves it on, and an early end does not bring it nearer.
  const until = state.block ? state.block.t0 + state.block.len * MIN : 0
  const step = state.block?.goal ?? ""
  const toldBlock = useRef(false)
  const { send } = program
  // What the program said when it did not take the block. It is told again when it answers after a silence.
  const [refused, setRefused] = useState("")
  const up = program.reach === "up"
  useEffect(() => {
    if (!until && !toldBlock.current) return
    toldBlock.current = until > 0
    // The extension looks at its tabs the moment the program knows, so open tabs on closed sites go at once.
    void send("/api/focus", { until, goal: step }).then((out) => {
      setRefused(typeof out === "string" ? out : "")
      window.postMessage("deep-focus:look", window.location.origin)
    })
  }, [until, step, send, up])
  const rec = program.status?.record
  const unclosed = program.reach === "down" ? `Nothing is closed. ${SILENT}` : program.reach === "up" ? refused : ""

  // A block that was just filed, by its end word or because nobody came back, is said once:
  // at once, or on arrival when it was filed while the panel was closed.
  const filed = useRef(state.blocks.length - filedOnLoad)
  useEffect(() => {
    const last = state.blocks[state.blocks.length - 1]
    if (state.blocks.length > filed.current) {
      notify(
        `Block: ${plural(last.min, "minute")} · ${plural(last.steps, "step")} written · ${pluralOrNo(last.breaks, "break")} · ${last.end}.`
      )
    }
    filed.current = state.blocks.length
  }, [state.blocks, notify])

  const start = (goal: string, how: Start = {}) => {
    if (startBlock(goal, now) === null) return false
    dispatch({ t: "block/start", goal, ...how })
    setOpen(null)
    return true
  }
  // An end word on a real block (25 minutes, or its own mark) finishes it: the reward follows. A shorter stop is said
  // in the one plain line every filed block gets, and nothing more.
  const inBlockDispatch = (a: Action) => {
    if (a.t === "block/stop" && a.end && state.block && counts(finishBlock(state.block, now, a.end))) setReward(true)
    dispatch(a)
  }
  // Never miss twice: said until today's first block.
  const missed = missedYesterday(state.blocks, now) && !state.blocks.some((b) => b.day === state.day)
  const quick = () => dispatch({ t: "block/start", goal: quickGoal(state.lines, now), len: missed ? 25 : BLOCK_MIN })
  const showTour = () => (go("today"), setTouring(true))

  // A block as the app opens, when that is on: once per opening of this window, never over a running block, the first
  // run or its tour, and only after a firm's notice was read. A reload (an update, F5) is no opening. (React's strict
  // mode, in development only, runs this first look twice and so sees a reload.)
  const [opening] = useState(() => {
    try {
      if (!session || session.getItem(OPENED)) return false
      session.setItem(OPENED, "1")
      return true
    } catch {
      return false
    }
  })
  const settled = useRef(!opening)
  const known = program.status !== null
  useEffect(() => {
    if (settled.current || !known || noticing) return
    settled.current = true
    if (state.auto && !state.block && !greeting && !touring && open === null && !reward) {
      dispatch({ t: "block/start", goal: quickGoal(state.lines, now), len: missed ? 25 : BLOCK_MIN })
    }
  }, [known, noticing, state.auto, state.block, state.lines, greeting, touring, open, reward, now, missed, dispatch])

  return (
    <MotionConfig reducedMotion="user">
      <div className={`grid min-h-screen grid-cols-1 ${slim ? "wide:grid-cols-[3.75rem_minmax(0,1fr)]" : "wide:grid-cols-[13.5rem_minmax(0,1fr)]"}`}>
        <Rail
          screen={screen}
          keys={state.keys}
          record={!rec?.on ? null : rec.fail ? "failing" : rec.paused > now ? "paused" : "on"}
          slim={slim}
          hide={noTasks ? "tasks" : undefined}
          onSlim={flipSlim}
          onKeys={() => setOpen("keys")}
        />
        {/* In a narrow window the player sits at the foot: room, so it never lies over the last row. */}
        <main className={`w-full max-w-[66rem] px-4 pt-4 wide:px-8 wide:pt-6 ${music.src ? "pb-60 wide:pb-24" : "pb-24"}`}>
          {ask && program.status?.shotsKept && <Shots ask={ask} onDone={program.refresh} />}
          <AnimatePresence initial={false}>
            {ask && program.status?.checkin && (
              <motion.div key={program.status.checkin.due} {...soft("modal")}>
                <CheckinAsk ask={ask} asked={program.status.checkin} os={program.status.os} onDone={program.refresh} onStale={program.refresh} />
              </motion.div>
            )}
          </AnimatePresence>
          <div key={screen} data-motion="page" data-from={at.left ? "left" : "right"}>
            {screen === "today" && (
              <Today
                state={state}
                now={now}
                note={note}
                music={music}
                program={program}
                extension={extension}
                own={own}
                dispatch={dispatch}
                onStart={() => setOpen("start")}
                notify={notify}
                missed={missed}
              />
            )}
            {screen === "week" && (
              <Week
                program={program}
                ask={ask}
                blocks={state.blocks}
                lines={state.lines}
                now={now}
                save={saveFile}
                report={report}
                onReport={setReport}
              />
            )}
            {screen === "blocking" && <Blocking program={program} extension={extension} own={own} now={now} />}
            {screen === "notes" && <Notes book={notebook} reach={program.reach} now={now} notify={notify} />}
            {screen === "tasks" && !noTasks && <Tasks ask={ask} reach={program.reach} lines={state.lines} now={now} dispatch={dispatch} notify={notify} />}
            {screen === "settings" && (
              <Settings program={program} ask={ask} extension={extension} own={own} now={now} save={saveFile} wallpaper={wallpaper} sound={sound} onSound={setSound} auto={state.auto === true} onAuto={(on) => dispatch({ t: "auto", on })} />
            )}
            {screen === "guide" && <Guide onTour={showTour} />}
            {screen === "music" && (
              <MusicSection
                tracks={state.music}
                music={music}
                keys={state.keys}
                carry={music.can ? "" : carryLink(state)}
                dispatch={dispatch}
                notify={notify}
              />
            )}
          </div>
        </main>
      </div>
      <KeysDialog
        open={open === "keys"}
        onClose={() => setOpen(null)}
        keys={state.keys}
        onKeys={(on) => dispatch({ t: "keys", on })}
      />
      {noticing && team && <FirmNotice program={program} team={team} />}
      {/* A new install starts its blocks as it opens; the tour shows how, and its last stop starts the first. */}
      {greeting && <Welcome program={program} onDone={() => (dispatch({ t: "auto", on: true }), showTour())} />}
      {tour && <Tour stops={STOPS} keys={state.keys} onDone={(go) => (setTouring(false), go && quick())} />}
      <Ritual
        open={open === "start"}
        first={state.lines.find((l) => !l.done)?.text ?? ""}
        len={missed ? 25 : BLOCK_MIN}
        status={program.status}
        ask={ask}
        extension={extension}
        own={own}
        music={hasMusic ? music : null}
        keys={state.keys}
        onStart={start}
        onClose={() => setOpen(null)}
      />
      {reward && !state.block && (
        <Reward streak={streak(state.blocks, now)} sound={sound} chime={chime} keys={state.keys} onClose={() => setReward(false)} />
      )}
      {state.block && (
        <BlockScreen
          block={state.block}
          now={now}
          keys={state.keys}
          rest={state.rest}
          origin={origin}
          music={hasMusic ? music : null}
          unclosed={unclosed}
          dispatch={inBlockDispatch}
        />
      )}
      <Dock src={music.src} turn={music.turn} frame={frame} onLoad={music.loaded} barred={voice} />
      <Notices items={notices} onDone={dismiss} lifted={music.src !== null} />
    </MotionConfig>
  )
}
