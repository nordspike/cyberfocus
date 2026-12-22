import { expect, it } from "vitest"

import { embedUrl, HELLO, hear, say } from "./player"

const HOME = "http://127.0.0.1:47800"
// disablekb: a key pressed inside the player does nothing there. Its M would mute it while the panel still says Playing.
const TAIL = "enablejsapi=1&playsinline=1&rel=0&disablekb=1&autoplay=1&origin=http%3A%2F%2F127.0.0.1%3A47800"

it("builds the address of a video and of a playlist, on the host that sets no cookies", () => {
  expect(embedUrl({ kind: "video", ref: "M7lc1UVf-VE" }, HOME)).toBe(
    `https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?${TAIL}`
  )
  expect(embedUrl({ kind: "list", ref: "PLBCF2DAC6FFB574DE" }, HOME)).toBe(
    `https://www.youtube-nocookie.com/embed/videoseries?list=PLBCF2DAC6FFB574DE&${TAIL}`
  )
})

it("speaks the player's own words", () => {
  expect(JSON.parse(HELLO)).toEqual({ event: "listening", id: 1, channel: "widget" })
  expect(JSON.parse(say("pauseVideo"))).toEqual({ event: "command", func: "pauseVideo", args: [] })
  expect(JSON.parse(say("seekTo", [0, true]))).toEqual({ event: "command", func: "seekTo", args: [0, true] })
})

it("hears what the player says", () => {
  expect(hear('{"event":"onReady","id":1}')).toEqual({ ready: true })
  expect(
    hear(
      JSON.stringify({
        event: "infoDelivery",
        info: { playerState: 1, videoData: { title: "Song" }, playlist: ["a", "b"], playlistIndex: 1, volume: 80 },
      })
    )
  ).toEqual({ state: 1, title: "Song", index: 1, count: 2 })
  expect(hear({ event: "initialDelivery", info: { playerState: 3, playlist: null } })).toEqual({ state: 3 })
  expect(hear('{"event":"onStateChange","info":2}')).toEqual({ state: 2 })
  expect(hear('{"event":"onError","info":150}')).toEqual({ error: 150 })
})

it("hears nothing in anything else", () => {
  for (const junk of ["", "{", "null", '{"event":"other"}', '{"event":"infoDelivery"}', 5, null, undefined]) {
    expect(hear(junk), String(junk)).toBeNull()
  }
  expect(hear('{"event":"infoDelivery","info":{"currentTime":4}}')).toBeNull()
  expect(hear('{"event":"onStateChange","info":"1"}')).toBeNull()
})
