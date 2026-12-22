import { expect, it } from "vitest"

import { KEY, load, parse, save } from "./persist"
import { fresh, reduce, TRACKS_MAX } from "./reduce"
import type { Action, State } from "./types"
import { memoryStorage } from "@/test/storage"

const now = new Date(2026, 11, 8, 10).getTime()
const run = (s: State, ...actions: Action[]) => actions.reduce((acc, a) => reduce(acc, a, now), s)
const A = "https://youtu.be/M7lc1UVf-VE"
const B = "https://www.youtube.com/playlist?list=PLBCF2DAC6FFB574DE"
const two = () => run(fresh(now), { t: "music/add", link: A }, { t: "music/add", link: B })

it("adds a video and a playlist under a first name", () => {
  expect(two().music).toEqual([
    { id: "m1", title: "YouTube video 1", kind: "video", ref: "M7lc1UVf-VE" },
    { id: "m2", title: "YouTube playlist 1", kind: "list", ref: "PLBCF2DAC6FFB574DE" },
  ])
})

it("gives each new track a first name no other track has", () => {
  const more = run(two(), { t: "music/add", link: "https://youtu.be/aaaaaaaaaaa" }, { t: "music/name", id: "m1", title: "Rain" })
  expect(more.music.map((m) => m.title)).toEqual(["Rain", "YouTube playlist 1", "YouTube video 2"])
  const again = run(more, { t: "music/add", link: "https://youtu.be/bbbbbbbbbbb" })
  expect(again.music[3].title).toBe("YouTube video 1")
})

it("adds nothing for a bad link, one already there, or a full list", () => {
  const s = two()
  expect(reduce(s, { t: "music/add", link: "hello" }, now)).toBe(s)
  expect(reduce(s, { t: "music/add", link: "https://www.youtube.com/watch?v=M7lc1UVf-VE" }, now)).toBe(s)
  let full = fresh(now)
  for (let i = 0; i < TRACKS_MAX + 3; i++) {
    full = reduce(full, { t: "music/add", link: `https://youtu.be/${String(i).padStart(11, "a")}` }, now)
  }
  expect(full.music).toHaveLength(TRACKS_MAX)
})

it("adds every new link of one paste, in order, each under a name of its own, until the list is full", () => {
  const paste = `${A}\nhttps://youtu.be/aaaaaaaaaaa\n${B}\nhttps://youtu.be/bbbbbbbbbbb`
  const s = run(fresh(now), { t: "music/add", link: A }, { t: "music/add", link: paste })
  expect(s.music.map((m) => [m.id, m.title, m.ref])).toEqual([
    ["m1", "YouTube video 1", "M7lc1UVf-VE"],
    ["m2", "YouTube video 2", "aaaaaaaaaaa"],
    ["m3", "YouTube playlist 1", "PLBCF2DAC6FFB574DE"],
    ["m4", "YouTube video 3", "bbbbbbbbbbb"],
  ])
  let nearly = fresh(now)
  for (let i = 0; i < TRACKS_MAX - 1; i++) {
    nearly = reduce(nearly, { t: "music/add", link: `https://youtu.be/${String(i).padStart(11, "c")}` }, now)
  }
  const full = reduce(nearly, { t: "music/add", link: paste }, now)
  expect(full.music).toHaveLength(TRACKS_MAX)
  expect(full.music[TRACKS_MAX - 1].ref).toBe("M7lc1UVf-VE")
})

it("takes the player's title for a video once, and never over a name he gave", () => {
  const heard = (s: State, id: string, title: string) => reduce(s, { t: "music/name", id, title, heard: true }, now)
  const named = heard(two(), "m1", "  Deep   work mix ")
  expect(named.music[0].title).toBe("Deep work mix")
  expect(heard(named, "m1", "Another title")).toBe(named)
  expect(heard(named, "m2", "First video of the playlist")).toBe(named)
})

it("renames, and keeps the old name when the new one is empty or the same", () => {
  const s = run(two(), { t: "music/name", id: "m2", title: "Brown noise" })
  expect(s.music[1].title).toBe("Brown noise")
  expect(reduce(s, { t: "music/name", id: "m2", title: "   " }, now)).toBe(s)
  expect(reduce(s, { t: "music/name", id: "m2", title: "Brown noise" }, now)).toBe(s)
  expect(reduce(s, { t: "music/name", id: "m9", title: "Nobody" }, now)).toBe(s)
  expect(run(s, { t: "music/name", id: "m2", title: "x".repeat(200) }).music[1].title).toHaveLength(80)
})

it("orders, removes and puts back like the lines", () => {
  const s = two()
  const turned = run(s, { t: "music/order", ids: ["m2", "m1"] })
  expect(turned.music.map((m) => m.id)).toEqual(["m2", "m1"])
  expect(reduce(s, { t: "music/order", ids: ["m1", "m1"] }, now)).toBe(s)
  expect(reduce(s, { t: "music/order", ids: ["m1", "m2"] }, now)).toBe(s)
  const less = run(s, { t: "music/remove", id: "m1" })
  expect(less.music.map((m) => m.id)).toEqual(["m2"])
  expect(reduce(less, { t: "music/remove", id: "m1" }, now)).toBe(less)
  const back = run(less, { t: "music/restore", track: s.music[0], at: 0 })
  expect(back.music).toEqual(s.music)
  expect(reduce(back, { t: "music/restore", track: s.music[0], at: 0 }, now)).toBe(back)
})

it("reads a state saved before music existed, with an empty list", () => {
  const old: Record<string, unknown> = { ...fresh(now) }
  delete old.music
  expect(parse(JSON.stringify(old))).toEqual(fresh(now))
})

it("refuses a list it cannot read: a track without a link, an unknown kind, one id twice", () => {
  const s = two()
  const withMusic = (music: unknown) => JSON.stringify({ ...s, music })
  expect(parse(withMusic(s.music))).toEqual(s)
  expect(parse(withMusic("none"))).toBeNull()
  expect(parse(withMusic([{ ...s.music[0], ref: "" }]))).toBeNull()
  expect(parse(withMusic([{ ...s.music[0], kind: "radio" }]))).toBeNull()
  expect(parse(withMusic([{ ...s.music[0], title: "" }]))).toBeNull()
  expect(parse(withMusic([s.music[0], s.music[0]]))).toBeNull()
})

it("keeps the list through a save and a load", () => {
  const store = memoryStorage()
  expect(save(store, two())).toBe(true)
  expect(load(store, now).state.music).toEqual(two().music)
  expect(store.getItem(KEY)).toContain("PLBCF2DAC6FFB574DE")
})
