import { cleanText, dayKey } from "@/lib/time"

import { parseLinks } from "./link"
import { finishBlock, isLeftOpen, REST_MIN, setBreak, showView, startBlock, tickBlock, writeStep } from "./block"
import type { Action, Block, State, Track } from "./types"

export const LINES_MAX = 3
export const LINE_MAX = 80
export const TRACKS_MAX = 20
export const TITLE_MAX = 80
/** What a track is called until the player names the video or he names it himself: "YouTube video 2". */
const FIRST_NAME = { video: "YouTube video", list: "YouTube playlist" } as const
const NAMED_BY_US = /^YouTube video \d+$/

/** The first name with the lowest number no other track carries, so no two rows read alike. */
function firstName(kind: Track["kind"], music: Track[]): string {
  for (let n = 1; ; n++) {
    const title = `${FIRST_NAME[kind]} ${n}`
    if (!music.some((m) => m.title === title)) return title
  }
}

export function fresh(now: number): State {
  return { v: 1, day: dayKey(now), seq: 0, lines: [], block: null, blocks: [], music: [], keys: true, rest: "breathe" }
}

/** A new date: what was ticked goes, what is left is carried over. */
function rollDay(s: State, now: number): State {
  const today = dayKey(now)
  if (s.day === today) return s
  return { ...s, day: today, lines: s.lines.filter((l) => !l.done) }
}

/** A block nobody came back to is filed at its length, so the next visit starts clean. */
function fileLeftOpen(s: State, now: number): State {
  if (!s.block || !isLeftOpen(s.block, now)) return s
  return { ...s, block: null, blocks: [...s.blocks, finishBlock(s.block, now, "left open")] }
}

/** The same things in the order of `ids`, or null when the ids are another set or nothing moves. */
function inOrder<T extends { id: string }>(list: T[], ids: string[]): T[] | null {
  const byId = new Map(list.map((x) => [x.id, x]))
  const sameSet = ids.length === list.length && new Set(ids).size === ids.length && ids.every((id) => byId.has(id))
  if (!sameSet || ids.every((id, i) => id === list[i].id)) return null
  return ids.map((id) => byId.get(id)!)
}

/** A removed thing back at its place, or null when the list is full or holds it already. */
function putBack<T extends { id: string }>(list: T[], item: T, at: number, max: number): T[] | null {
  if (list.length >= max || list.some((x) => x.id === item.id)) return null
  const i = Math.max(0, Math.min(at, list.length))
  return [...list.slice(0, i), item, ...list.slice(i)]
}

/** Puts a changed block back, after the clock has had its say. */
function withBlock(s: State, b: Block, now: number): State {
  const block = tickBlock(b, now)
  return block === s.block ? s : { ...s, block }
}

/**
 * The whole panel in one function: the state and an action in, the next state out.
 * An action that changes nothing returns the same object, so nothing is redrawn or saved for it.
 */
export function reduce(before: State, a: Action, now: number): State {
  const s = fileLeftOpen(rollDay(before, now), now)
  switch (a.t) {
    case "line/add": {
      const text = cleanText(a.text, LINE_MAX)
      if (!text || s.lines.length >= LINES_MAX) return s
      const seq = s.seq + 1
      return { ...s, seq, lines: [...s.lines, { id: `l${seq}`, text, done: false, since: s.day }] }
    }
    case "line/tick": {
      const line = s.lines.find((l) => l.id === a.id)
      if (!line || line.done === a.done) return s
      return { ...s, lines: s.lines.map((l) => (l === line ? { ...l, done: a.done } : l)) }
    }
    case "line/order": {
      const lines = inOrder(s.lines, a.ids)
      return lines ? { ...s, lines } : s
    }
    case "line/remove":
      if (!s.lines.some((l) => l.id === a.id)) return s
      return { ...s, lines: s.lines.filter((l) => l.id !== a.id) }
    case "line/restore": {
      const lines = putBack(s.lines, a.line, a.at, LINES_MAX)
      return lines ? { ...s, lines } : s
    }
    case "music/add": {
      // One link or a paste of several: every new one is added, in order, while there is room.
      let { seq, music } = s
      for (const found of parseLinks(a.link)) {
        if (music.length >= TRACKS_MAX) break
        if (music.some((m) => m.kind === found.kind && m.ref === found.ref)) continue
        seq += 1
        music = [...music, { id: `m${seq}`, title: firstName(found.kind, music), ...found }]
      }
      return music === s.music ? s : { ...s, seq, music }
    }
    case "music/name": {
      const title = cleanText(a.title, TITLE_MAX)
      const track = s.music.find((m) => m.id === a.id)
      if (!track || !title || title === track.title) return s
      // What the player calls a video is taken once, and never over a name he gave it.
      if (a.heard && !NAMED_BY_US.test(track.title)) return s
      return { ...s, music: s.music.map((m) => (m === track ? { ...m, title } : m)) }
    }
    case "music/order": {
      const music = inOrder(s.music, a.ids)
      return music ? { ...s, music } : s
    }
    case "music/remove":
      if (!s.music.some((m) => m.id === a.id)) return s
      return { ...s, music: s.music.filter((m) => m.id !== a.id) }
    case "music/restore": {
      const music = putBack(s.music, a.track, a.at, TRACKS_MAX)
      return music ? { ...s, music } : s
    }
    case "keys":
      return s.keys === a.on ? s : { ...s, keys: a.on }
    case "auto":
      return s.auto === a.on ? s : { ...s, auto: a.on }
    case "rest": {
      if (s.rest === a.rest) return s
      const next = { ...s, rest: a.rest }
      // Picked in the middle of a break, the new rest starts with a clock of its own.
      return s.block ? withBlock(next, setBreak(s.block, REST_MIN[a.rest], now), now) : next
    }
    case "block/start": {
      const block = s.block ? null : startBlock(a.goal, now, a)
      return block ? { ...s, block } : s
    }
    case "block/view":
      return s.block ? withBlock(s, showView(s.block, a.view, now, s.rest), now) : s
    case "block/break":
      return s.block ? withBlock(s, setBreak(s.block, a.min, now), now) : s
    case "block/step":
      return s.block ? withBlock(s, writeStep(s.block, a.text, now), now) : s
    case "block/stop":
      if (!s.block) return s
      return { ...s, block: null, blocks: [...s.blocks, finishBlock(s.block, now, a.end ?? "ended early")] }
    case "tick":
      return s.block ? withBlock(s, s.block, now) : s
  }
}
