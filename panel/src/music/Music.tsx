import { ChevronDown, ChevronUp, GripVertical, Pause, Pencil, Play, Plus, SkipForward, X } from "lucide-react"
import { AnimatePresence, Reorder, useDragControls } from "motion/react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { FormEvent } from "react"

import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { plural } from "@/lib/time"
import { parseLinks } from "@/state/link"
import { TITLE_MAX, TRACKS_MAX } from "@/state/reduce"
import type { Action, Track } from "@/state/types"

import type { Music } from "./useMusic"

/** Play or pause, and next: on Today, on the Music screen and, quieter, in the block. */
export function PlayBar({ music, keys, quiet = false }: { music: Music; keys: boolean; quiet?: boolean }) {
  const variant = quiet ? "ghost" : "outline"
  const icon = music.playing ? <Pause /> : <Play />
  const hint = (letter: string) =>
    keys && (
      <Kbd aria-hidden="true">
        {letter}
      </Kbd>
    )
  return (
    <>
      <Button variant={variant} size="lg" onClick={music.toggle}>
        {/* Outside a block the icon swaps softly (transitions.dev, icon swap); in it, where only the timer moves, it just changes. */}
        {quiet ? icon : <span key={String(music.playing)} aria-hidden="true" data-motion="swap">{icon}</span>}
        {music.playing ? "Pause music" : "Play music"}
        {hint("M")}
      </Button>
      <Button variant={variant} size="lg" onClick={music.next}>
        <SkipForward />
        Next track
        {hint("N")}
      </Button>
    </>
  )
}

/**
 * What plays, and why something did not: after a video that could not play, both.
 * With `shimmer`, never in a block, a new track's title catches the light twice as it starts (transitions.dev, shimmer text).
 */
export function NowPlaying({ music, className, shimmer = false }: { music: Music; className?: string; shimmer?: boolean }) {
  return (
    <>
      {music.trouble && (
        <p role="alert" className={className}>
          {music.trouble}
        </p>
      )}
      {music.on && (
        <p key={music.on} data-motion={shimmer && music.playing ? "shimmer" : undefined} className={cn("text-sm text-muted-foreground", className)}>
          {`${music.playing ? "Playing" : "Paused"}: ${music.on}`}
        </p>
      )}
    </>
  )
}

function NameField({ track, onDone }: { track: Track; onDone: (title: string | null) => void }) {
  const [text, setText] = useState(track.title)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [])
  // Once only: Enter or Escape ends it, and the field's leaving must not end it a second time.
  const ended = useRef(false)
  const end = (title: string | null) => {
    if (ended.current) return
    ended.current = true
    onDone(title)
  }
  return (
    <Input
      ref={field}
      aria-label={`Name for ${track.title}`}
      value={text}
      maxLength={TITLE_MAX}
      autoComplete="off"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => end(text)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== "Escape") return
        // Without this the same press would go on to the button the focus returns to, and open the field again.
        e.preventDefault()
        end(e.key === "Enter" ? text : null)
      }}
      className="h-10 min-w-0 flex-1 text-base md:text-base"
    />
  )
}

type RowProps = {
  track: Track
  index: number
  count: number
  music: Music
  editing: boolean
  onEdit: () => void
  onName: (title: string | null) => void
  onMove: (by: -1 | 1) => void
  onRemove: () => void
}

function Row({ track, index, count, music, editing, onEdit, onName, onMove, onRemove }: RowProps) {
  const drag = useDragControls()
  const id = `track-${track.id}`
  const here = music.at === track.id
  const playing = here && music.playing
  return (
    <Reorder.Item
      value={track.id}
      layout="position"
      dragListener={false}
      dragControls={drag}
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="relative flex items-center gap-2 border-b bg-background py-2"
    >
      {/* Dragging is for the pointer; the Move buttons do the same from the keyboard. */}
      <span
        aria-hidden="true"
        onPointerDown={(e) => drag.start(e)}
        className="grid size-8 flex-none cursor-grab touch-none place-items-center text-muted-foreground active:cursor-grabbing"
      >
        <GripVertical className="size-5" />
      </span>
      <Button
        variant={here ? "default" : "outline"}
        size="icon"
        aria-label={`${playing ? "Pause" : "Play"} ${track.title}`}
        onClick={() => music.play(track.id)}
      >
        <span key={String(playing)} aria-hidden="true" data-motion="swap">
          {playing ? <Pause /> : <Play />}
        </span>
      </Button>
      {editing ? (
        <NameField track={track} onDone={onName} />
      ) : (
        <span className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", here && "font-semibold")}>{track.title}</span>
      )}
      <Button id={`${id}-name`} variant="ghost" size="icon" aria-label={`Rename ${track.title}`} onClick={onEdit}>
        <Pencil />
      </Button>
      <Button
        id={`${id}-up`}
        variant="ghost"
        size="icon"
        aria-label={`Move ${track.title} up`}
        disabled={index === 0}
        onClick={() => onMove(-1)}
      >
        <ChevronUp />
      </Button>
      <Button
        id={`${id}-down`}
        variant="ghost"
        size="icon"
        aria-label={`Move ${track.title} down`}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        <ChevronDown />
      </Button>
      <Button variant="ghost" size="icon" aria-label={`Remove ${track.title}`} onClick={onRemove}>
        <X />
      </Button>
    </Reorder.Item>
  )
}

type AddProps = { tracks: Track[]; onAdd: (text: string) => void; notify: (text: string) => void }

function AddLink({ tracks, onAdd, notify }: AddProps) {
  const [text, setText] = useState("")
  const [wrong, setWrong] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  /** Adds every new link the text holds, and says whether there was one. What cannot be added is said in words, under the field. */
  const add = (raw: string) => {
    const found = parseLinks(raw)
    const known = found.filter((f) => tracks.some((t) => t.kind === f.kind && t.ref === f.ref)).length
    const fresh = found.length - known
    const why = !found.length
      ? "That is not a YouTube link."
      : fresh
        ? null
        : found.length === 1
          ? "That one is in the list already."
          : "Those are in the list already."
    setWrong(why)
    if (why) return false
    onAdd(raw)
    field.current?.focus()
    if (found.length === 1) return true
    const added = Math.min(fresh, TRACKS_MAX - tracks.length)
    notify(
      `${plural(added, "link")} added.` +
        (known ? ` ${known} ${known === 1 ? "was" : "were"} in the list already.` : "") +
        (fresh > added ? ` The list is full at ${TRACKS_MAX}: ${fresh - added} did not fit.` : "")
    )
    return true
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (add(text)) setText("")
  }
  return (
    <form noValidate onSubmit={submit} className="mt-3 flex flex-wrap gap-2">
      <label htmlFor="music-new" className="sr-only">
        A YouTube link
      </label>
      <Input
        id="music-new"
        ref={field}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setWrong(null)
        }}
        // Several links pasted at once go straight into the list, past what the field holds; one stays in the field, as typed text does.
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text")
          if (parseLinks(pasted).length < 2) return
          e.preventDefault()
          add(pasted)
        }}
        aria-invalid={wrong ? true : undefined}
        aria-describedby={wrong ? "music-wrong" : undefined}
        placeholder="A YouTube link, or several"
        autoComplete="off"
        className="h-10 min-w-48 flex-1 text-base md:text-base"
      />
      <Button type="submit" variant="outline" size="lg">
        <Plus />
        Add the link
      </Button>
      {wrong && (
        <p id="music-wrong" role="alert" className="basis-full">
          {wrong}
        </p>
      )}
    </form>
  )
}

type Props = {
  tracks: Track[]
  music: Music
  keys: boolean
  /** The link that takes this copy's lines to the app, for a page opened from disk. */
  carry: string
  dispatch: (a: Action) => void
  notify: (text: string, undo?: () => void) => void
}

/** The Music screen: his own list of YouTube videos and playlists. Play, name, drag or move, remove with an Undo, add. */
export function MusicSection({ tracks, music, keys, carry, dispatch, notify }: Props) {
  const ids = tracks.map((t) => t.id)
  const [editing, setEditing] = useState<string | null>(null)
  // After a move or a new name the same row keeps the focus.
  const refocus = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!refocus.current) return
    document.getElementById(refocus.current)?.focus()
    refocus.current = null
  }, [tracks, editing])

  const head = (
    <h1 id="h-music" tabIndex={-1} className="mb-4 text-2xl font-semibold tracking-[-0.01em]">
      Music
    </h1>
  )
  if (!music.can) {
    return (
      <section aria-labelledby="h-music">
        {head}
        <p className="text-muted-foreground">
          YouTube does not play in a page opened from disk. Start the CYBERFOCUS app and use it there.
        </p>
        <p className="mt-2">
          <a
            href={carry}
            className="inline-flex min-h-10 items-center rounded-lg border border-foreground px-3 font-semibold"
          >
            Open the app with these lines and blocks
          </a>
        </p>
      </section>
    )
  }

  const move = (index: number, by: -1 | 1) => {
    const to = index + by
    const next = [...ids]
    ;[next[index], next[to]] = [next[to], next[index]]
    // At the top or the foot the pressed button goes grey, so the focus takes the other one.
    const stuck = by === -1 ? to === 0 : to === next.length - 1
    refocus.current = `track-${ids[index]}-${(by === -1) !== stuck ? "up" : "down"}`
    dispatch({ t: "music/order", ids: next })
  }
  const name = (track: Track, title: string | null) => {
    if (editing !== track.id) return
    if (title !== null) dispatch({ t: "music/name", id: track.id, title })
    refocus.current = `track-${track.id}-name`
    setEditing(null)
  }
  const remove = (track: Track, at: number) => {
    dispatch({ t: "music/remove", id: track.id })
    notify("Removed.", () => dispatch({ t: "music/restore", track, at }))
  }

  return (
    <section aria-labelledby="h-music">
      {head}
      <p className="mb-2 text-sm text-muted-foreground">
        YouTube videos and playlists: paste one link, or several at once. The player sits in the corner, and goes quiet for the boring break.
      </p>
      {tracks.length === 0 ? (
        <p className="text-muted-foreground">No music yet. Paste a YouTube link.</p>
      ) : (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <PlayBar music={music} keys={keys} />
            <NowPlaying music={music} shimmer />
          </div>
          <Reorder.Group
            as="ul"
            axis="y"
            values={ids}
            onReorder={(next: string[]) => dispatch({ t: "music/order", ids: next })}
            aria-labelledby="h-music"
            className="border-t"
          >
            <AnimatePresence initial={false}>
              {tracks.map((track, index) => (
                <Row
                  key={track.id}
                  track={track}
                  index={index}
                  count={tracks.length}
                  music={music}
                  editing={editing === track.id}
                  onEdit={() => setEditing(track.id)}
                  onName={(title) => name(track, title)}
                  onMove={(by) => move(index, by)}
                  onRemove={() => remove(track, index)}
                />
              ))}
            </AnimatePresence>
          </Reorder.Group>
        </>
      )}
      {tracks.length < TRACKS_MAX && (
        <AddLink tracks={tracks} onAdd={(link) => dispatch({ t: "music/add", link })} notify={notify} />
      )}
    </section>
  )
}
