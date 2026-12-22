import { expect, it } from "vitest"

import { parseLink, parseLinks } from "./link"

it("reads a video from the usual link shapes", () => {
  for (const link of [
    "https://www.youtube.com/watch?v=M7lc1UVf-VE",
    "https://youtube.com/watch?v=M7lc1UVf-VE&t=42s",
    "https://m.youtube.com/watch?v=M7lc1UVf-VE",
    "https://music.youtube.com/watch?v=M7lc1UVf-VE",
    "https://youtu.be/M7lc1UVf-VE?si=abc",
    "https://www.youtube.com/live/M7lc1UVf-VE",
    "https://www.youtube.com/shorts/M7lc1UVf-VE",
    "https://www.youtube.com/embed/M7lc1UVf-VE",
    "  youtube.com/watch?v=M7lc1UVf-VE  ",
  ]) {
    expect(parseLink(link), link).toEqual({ kind: "video", ref: "M7lc1UVf-VE" })
  }
})

it("reads a playlist, also from a video inside it", () => {
  const list = { kind: "list", ref: "PLBCF2DAC6FFB574DE" }
  expect(parseLink("https://www.youtube.com/playlist?list=PLBCF2DAC6FFB574DE")).toEqual(list)
  expect(parseLink("https://www.youtube.com/watch?v=M7lc1UVf-VE&list=PLBCF2DAC6FFB574DE&index=2")).toEqual(list)
})

it("takes the video when the list is one of YouTube's own mixes, which play nowhere else", () => {
  expect(parseLink("https://www.youtube.com/watch?v=M7lc1UVf-VE&list=RDM7lc1UVf-VE")).toEqual({
    kind: "video",
    ref: "M7lc1UVf-VE",
  })
})

it("refuses everything else", () => {
  for (const link of [
    "",
    "hello",
    "https://example.com/watch?v=M7lc1UVf-VE",
    "https://youtube.com.evil.example/watch?v=M7lc1UVf-VE",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/",
    "https://www.youtube.com/@channel",
    "javascript:alert(1)",
  ]) {
    expect(parseLink(link), link).toBeNull()
  }
})

it("reads every link of one paste: on lines of their own, between other words, or run together", () => {
  const paste =
    "https://www.youtube.com/watch?v=3j52qmb4J1o\n\nhttps://youtu.be/Rb6-7jvaazw\n\nNSDR:\nhttps://www.youtube.com/watch?v=dqNOti4e5Qw&list=PLlI82_5S2US8-nNdj9GbPVB4DB1tbQmrN"
  expect(parseLinks(paste)).toEqual([
    { kind: "video", ref: "3j52qmb4J1o" },
    { kind: "video", ref: "Rb6-7jvaazw" },
    { kind: "list", ref: "PLlI82_5S2US8-nNdj9GbPVB4DB1tbQmrN" },
  ])
  // A one-line field drops the line breaks, so the links arrive run together.
  expect(parseLinks("https://youtu.be/3j52qmb4J1ohttps://youtu.be/Rb6-7jvaazw")).toHaveLength(2)
})

it("takes a link once, drops the comma or full stop after it, and finds nothing in plain words", () => {
  expect(parseLinks("https://youtu.be/3j52qmb4J1o, https://www.youtube.com/watch?v=3j52qmb4J1o.")).toEqual([
    { kind: "video", ref: "3j52qmb4J1o" },
  ])
  expect(parseLinks("no links here")).toEqual([])
  expect(parseLinks("")).toEqual([])
})

it("reads links that stand in brackets or quotes, as chats and mail write them", () => {
  const text = '<https://youtu.be/M7lc1UVf-VE> "https://youtu.be/aaaaaaaaaaa" (https://youtu.be/bbbbbbbbbbb) [https://youtu.be/ccccccccccc]! \'https://youtu.be/ddddddddddd\'?'
  expect(parseLinks(text).map((f) => f.ref)).toEqual(["M7lc1UVf-VE", "aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd"])
})
