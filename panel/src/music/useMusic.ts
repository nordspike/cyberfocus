import { useCallback, useEffect, useRef, useState } from "react"

import type { Track } from "@/state/types"

import { embedUrl, HELLO, hear, say, YT } from "./player"

const ANSWER_MS = 10_000
/** What sets the player going. From one of these until it answers, the music is on its way. */
const STARTS = ["playVideo", "playVideoAt", "nextVideo"]
const WHY: Record<number, string> = {
  2: "YouTube does not know this link",
  100: "it is gone or private",
  101: "its owner does not let it play outside YouTube",
  150: "its owner does not let it play outside YouTube",
}

export type Music = {
  /** False in a page opened from disk, where YouTube refuses to play. */
  can: boolean
  /** The track that is loaded and the address its frame shows. Both are null until the first Play. */
  at: string | null
  src: string | null
  /** Counts the loads: each one gets a frame of its own. */
  turn: number
  playing: boolean
  /** What the player says is on. */
  on: string | null
  trouble: string | null
  /** The frame's own load event. */
  loaded: () => void
  play: (id: string) => void
  toggle: () => void
  next: () => void
  /** The boring break has no audio: quiet at its start, also for music that is still on its way, and back at its end. */
  hush: () => void
  back: () => void
  /** Stops what plays, also music still on its way, and nothing brings it back but a press. */
  stop: () => void
}

type Loaded = { id: string; src: string; turn: number }

/**
 * One YouTube player for the panel's music, in a frame that exists only after the first Play.
 * `onTitle` hears what the player calls a video, so a track can take that as its name.
 * The break's spoken rest has a second one of these, for itself; the two never play together.
 */
export function useMusic(
  tracks: Track[],
  origin: string | null,
  onTitle: (id: string, title: string) => void,
  /** Play what was asked for and stop at its end: the spoken rest is heard once. */
  once = false
): { music: Music; frame: (el: HTMLIFrameElement | null) => void } {
  const [at, setAt] = useState<Loaded | null>(null)
  const [playing, setPlaying] = useState(false)
  const [on, setOn] = useState<string | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  const frame = useRef<HTMLIFrameElement | null>(null)
  // What the callbacks have to know between two draws.
  const live = useRef({
    tracks,
    onTitle,
    at: null as Loaded | null,
    playing: false,
    /** It was told to play and has not said yet that it does. */
    asked: false,
    /** The frame holds the page that was asked for: until then an older player may still be talking. */
    in: false,
    heard: false,
    /** This player did not answer in time, or could not play: his next Play loads it anew instead of talking to it. */
    bad: false,
    state: -1,
    index: 0,
    count: 0,
    fails: 0,
    /** The break made it quiet: it comes back with the step. */
    held: false,
    /** The break began while a play was still on its way: that play is stopped as it lands. */
    late: false,
    greet: 0,
    wait: 0,
  })
  useEffect(() => {
    live.current.tracks = tracks
    live.current.onTitle = onTitle
  })

  const setFrame = useCallback((el: HTMLIFrameElement | null) => {
    frame.current = el
  }, [])

  const send = useCallback((func: string, args?: unknown[]) => {
    if (STARTS.includes(func)) live.current.asked = true
    else if (func === "pauseVideo") live.current.asked = false
    frame.current?.contentWindow?.postMessage(say(func, args), YT)
  }, [])

  const quiet = useCallback(() => {
    window.clearInterval(live.current.greet)
    window.clearTimeout(live.current.wait)
  }, [])
  useEffect(() => quiet, [quiet])

  const load = useCallback(
    (track: Track) => {
      if (!origin) return
      const s = live.current
      quiet()
      const next = { id: track.id, src: embedUrl(track, origin), turn: (s.at?.turn ?? 0) + 1 }
      // A new frame starts by itself. What the break keeps quiet stays quiet: that is not for a load to undo.
      Object.assign(s, { at: next, playing: false, asked: true, in: false, heard: false, bad: false, state: -1, index: 0, count: 0 })
      s.wait = window.setTimeout(() => {
        quiet()
        s.bad = true
        setTrouble("YouTube did not answer. Check the connection, or whether YouTube is closed at this hour.")
      }, ANSWER_MS)
      setAt(next)
      setPlaying(false)
      setOn(null)
    },
    [origin, quiet]
  )

  const loaded = useCallback(() => {
    const s = live.current
    if (s.heard) return
    s.in = true
    const greet = () => frame.current?.contentWindow?.postMessage(HELLO, YT)
    window.clearInterval(s.greet)
    greet()
    s.greet = window.setInterval(greet, 250)
  }, [])

  /** On to the next track of the list, around to the first. A lone track starts over. */
  const advance = useCallback(() => {
    const s = live.current
    const i = s.tracks.findIndex((t) => t.id === s.at?.id)
    const track = s.tracks[(i + 1) % s.tracks.length]
    if (!track) return
    if (track.id !== s.at?.id || s.bad) load(track)
    else if (track.kind === "list") send("playVideoAt", [0])
    else {
      send("seekTo", [0, true])
      send("playVideo")
    }
  }, [load, send])

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const s = live.current
      if (!s.in || e.origin !== YT || !frame.current || e.source !== frame.current.contentWindow) return
      const h = hear(e.data)
      if (!h) return
      if (!s.heard) {
        s.heard = true
        quiet()
        // It answers after all: what was said about its silence is taken back.
        if (s.bad) {
          s.bad = false
          setTrouble(null)
        }
        send("addEventListener", ["onStateChange"])
        send("addEventListener", ["onError"])
      }
      const track = s.tracks.find((t) => t.id === s.at?.id)
      if (h.index !== undefined) s.index = h.index
      if (h.count !== undefined) s.count = h.count
      if (h.title) {
        setOn(h.title)
        if (track?.kind === "video") s.onTitle(track.id, h.title)
      }
      if (h.error !== undefined) {
        s.fails += 1
        s.playing = false
        s.asked = false
        s.bad = true
        setPlaying(false)
        setOn(null)
        setTrouble(`${track?.title ?? "This one"} cannot play here: ${WHY[h.error] ?? "YouTube could not play it"}.`)
        // A playlist steps over a video it cannot play by itself. A video gives way to the next, one round at most.
        if (track?.kind !== "list" && s.fails < s.tracks.length) advance()
        return
      }
      if (h.state === undefined || h.state === s.state) return
      s.state = h.state
      if (h.state === 3) return // loading: neither playing nor stopped
      if (h.state === 1 || h.state === 2) s.asked = false
      if (h.state === 1) {
        s.fails = 0
        s.bad = false
        // It was told to play before the break began and starts only now: the break stays quiet.
        if (s.late) {
          s.late = false
          send("pauseVideo")
          return
        }
      }
      s.playing = h.state === 1
      setPlaying(s.playing)
      // An end after an error is not an end to go on from: the round of tries is over, and the words stay.
      if (h.state !== 0 || s.bad || once) return
      if (track?.kind !== "list" || s.index >= s.count - 1) advance()
      // A playlist goes on to its next video by itself.
      else s.asked = true
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [advance, once, quiet, send])

  const flip = useCallback(() => {
    send(live.current.playing ? "pauseVideo" : "playVideo")
  }, [send])

  /** A press of his own: what it starts is wanted, in a break too. */
  const begin = useCallback(() => {
    setTrouble(null)
    Object.assign(live.current, { fails: 0, held: false, late: false })
  }, [])

  const play = useCallback(
    (id: string) => {
      const s = live.current
      const track = s.tracks.find((t) => t.id === id)
      if (!track) return
      begin()
      if (s.at?.id === id && !s.bad) flip()
      else load(track)
    },
    [begin, flip, load]
  )

  const toggle = useCallback(() => {
    const s = live.current
    begin()
    const track = s.tracks.find((t) => t.id === s.at?.id) ?? s.tracks[0]
    if (s.at && !s.bad) flip()
    else if (track) load(track)
  }, [begin, flip, load])

  const next = useCallback(() => {
    const s = live.current
    begin()
    const track = s.tracks.find((t) => t.id === s.at?.id)
    if (!s.at) {
      if (s.tracks[0]) load(s.tracks[0])
    } else if (track?.kind === "list" && s.index < s.count - 1) send("nextVideo")
    else advance()
  }, [advance, begin, load, send])

  const hush = useCallback(() => {
    const s = live.current
    if (!s.playing && !s.asked) return
    s.late = !s.playing
    s.held = true
    send("pauseVideo")
  }, [send])

  const stop = useCallback(() => {
    const s = live.current
    if (!s.playing && !s.asked) return
    s.late = !s.playing
    s.held = false
    send("pauseVideo")
  }, [send])

  const back = useCallback(() => {
    const s = live.current
    s.late = false
    if (!s.held) return
    s.held = false
    send("playVideo")
  }, [send])

  const music = {
    can: origin !== null,
    at: at?.id ?? null,
    src: at?.src ?? null,
    turn: at?.turn ?? 0,
    playing,
    on,
    trouble,
    loaded,
    play,
    toggle,
    next,
    hush,
    back,
    stop,
  }
  return { music, frame: setFrame }
}
