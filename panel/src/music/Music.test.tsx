import { act, fireEvent, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { UserEvent } from "@testing-library/user-event"
import { beforeAll, beforeEach, expect, it, vi } from "vitest"

import { App } from "@/App"
import { KEY, parse } from "@/state/persist"
import { fresh } from "@/state/reduce"
import type { Track } from "@/state/types"
import { memoryStorage } from "@/test/storage"

import { embedUrl, HELLO, say, YT } from "./player"

const start = new Date(2026, 11, 8, 10).getTime()
const HOME = "http://127.0.0.1:47800"
const one: Track = { id: "m1", title: "One", kind: "video", ref: "M7lc1UVf-VE" }
const two: Track = { id: "m2", title: "Two", kind: "video", ref: "aaaaaaaaaaa" }
const three: Track = { id: "m3", title: "Three", kind: "video", ref: "bbbbbbbbbbb" }
const list: Track = { id: "m4", title: "YouTube playlist 1", kind: "list", ref: "PLBCF2DAC6FFB574DE" }

/** The stand-in for YouTube: what the page told the player, and a way for the player to answer. */
const sent: string[] = []
const yt = {
  postMessage(text: string, to: string) {
    expect(to).toBe(YT)
    sent.push(text)
  },
}
/** The same for the spoken rest's own player. */
const restSent: string[] = []
const restYt = {
  postMessage(text: string, to: string) {
    expect(to).toBe(YT)
    restSent.push(text)
  },
}
beforeAll(() => {
  Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
    configurable: true,
    get(this: HTMLIFrameElement) {
      return this.title === "NSDR player" ? restYt : yt
    },
  })
})
beforeEach(() => {
  sent.length = 0
  restSent.length = 0
})

function setup(music: Track[] = [], origin: string | null = HOME) {
  const storage = memoryStorage()
  if (music.length) storage.setItem(KEY, JSON.stringify({ ...fresh(start), seq: 9, music }))
  window.location.hash = "#music"
  const view = render(<App storage={storage} clock={() => start} origin={origin} />)
  return { storage, user: userEvent.setup(), ...view }
}

const says = (message: object, from: string = YT, source: unknown = yt) =>
  act(() => {
    const e = new Event("message")
    Object.assign(e, { data: JSON.stringify(message), origin: from, source })
    window.dispatchEvent(e)
  })
const frame = () => screen.getByTitle<HTMLIFrameElement>("YouTube player")
const answers = () => {
  fireEvent.load(frame())
  return says({ event: "onReady" })
}
const plays = (title: string, more: object = {}) =>
  says({ event: "infoDelivery", info: { playerState: 1, videoData: { title }, ...more } })
const field = () => screen.getByRole("textbox", { name: "A YouTube link" })
const names = () =>
  within(screen.getByRole("list", { name: "Music" }))
    .queryAllByRole("listitem")
    .map((li) => li.querySelector("span:not([aria-hidden])")?.textContent)
const button = (name: string) => screen.getByRole("button", { name })
const away = () => act(() => (document.activeElement as HTMLElement | null)?.blur())

async function inBlock(user: UserEvent) {
  await user.keyboard("b")
  await user.type(within(screen.getByRole("dialog", { name: "Start a block" })).getByRole("textbox"), "Write the lines{Enter}{Enter}{Enter}")
  await screen.findByRole("heading", { name: "Write the lines" })
}

it("adds a link, and says so when it is not one or is there already", async () => {
  const { user, storage } = setup()
  expect(screen.getByText("No music yet. Paste a YouTube link.")).toBeInTheDocument()
  await user.type(field(), "hello{Enter}")
  expect(screen.getByRole("alert")).toHaveTextContent("That is not a YouTube link.")
  await user.clear(field())
  await user.type(field(), "https://youtu.be/M7lc1UVf-VE{Enter}")
  expect(names()).toEqual(["YouTube video 1"])
  expect(field()).toHaveValue("")
  expect(screen.queryByRole("alert")).toBeNull()
  expect(parse(storage.getItem(KEY)!)?.music).toHaveLength(1)
  await user.type(field(), "https://www.youtube.com/watch?v=M7lc1UVf-VE{Enter}")
  expect(screen.getByRole("alert")).toHaveTextContent("That one is in the list already.")
  expect(names()).toHaveLength(1)
})

it("takes several links from one paste, at once, and says how many it added", async () => {
  const { user, storage } = setup([one])
  await user.click(field())
  await user.paste("https://youtu.be/M7lc1UVf-VE\n\nhttps://youtu.be/aaaaaaaaaaa\nNSDR:\nhttps://www.youtube.com/playlist?list=PLBCF2DAC6FFB574DE")
  expect(names()).toEqual(["One", "YouTube video 1", "YouTube playlist 1"])
  expect(field()).toHaveValue("")
  expect(field()).toHaveFocus()
  expect(screen.getByRole("status")).toHaveTextContent("2 links added. 1 was in the list already.")
  expect(parse(storage.getItem(KEY)!)?.music).toHaveLength(3)
})

it("adds several typed links on one Enter, and a link that stands among other words", async () => {
  const { user } = setup()
  await user.type(field(), "https://youtu.be/M7lc1UVf-VE https://youtu.be/aaaaaaaaaaa{Enter}")
  expect(names()).toEqual(["YouTube video 1", "YouTube video 2"])
  expect(screen.getByRole("status")).toHaveTextContent("2 links added.")
  await user.type(field(), "NSDR: https://youtu.be/bbbbbbbbbbb{Enter}")
  expect(names()).toHaveLength(3)
})

it("leaves one pasted link in the field, to be added by hand as before", async () => {
  const { user } = setup()
  await user.click(field())
  await user.paste("https://youtu.be/M7lc1UVf-VE")
  expect(field()).toHaveValue("https://youtu.be/M7lc1UVf-VE")
  expect(screen.getByText("No music yet. Paste a YouTube link.")).toBeInTheDocument()
})

it("says so when every link of a paste is in the list already", async () => {
  const { user } = setup([one, two])
  await user.click(field())
  await user.paste("https://youtu.be/M7lc1UVf-VE https://youtu.be/aaaaaaaaaaa")
  expect(screen.getByRole("alert")).toHaveTextContent("Those are in the list already.")
  expect(names()).toHaveLength(2)
  expect(field()).toHaveValue("")
})

it("leaves what the field already held when several links are pasted after it", async () => {
  const { user } = setup()
  await user.type(field(), "https://youtu.be/bbbbbbbbbbb")
  await user.paste("https://youtu.be/M7lc1UVf-VE https://youtu.be/aaaaaaaaaaa")
  expect(names()).toEqual(["YouTube video 1", "YouTube video 2"])
  expect(field()).toHaveValue("https://youtu.be/bbbbbbbbbbb")
})

it("adds what fits when a paste is longer than the room left, and says what did not fit", async () => {
  const many: Track[] = Array.from({ length: 18 }, (_, i) => ({ id: `x${i}`, title: `T${i}`, kind: "video", ref: String(i).padStart(11, "c") }))
  const { user } = setup([one, ...many])
  await user.click(field())
  await user.paste("https://youtu.be/aaaaaaaaaaa https://youtu.be/bbbbbbbbbbb https://youtu.be/ddddddddddd")
  expect(names()).toHaveLength(20)
  expect(screen.getByRole("status")).toHaveTextContent("1 link added. The list is full at 20: 2 did not fit.")
})

it("asks YouTube for nothing until Play, then plays on one press and takes the video's name", async () => {
  const { user } = setup([{ ...one, title: "YouTube video 1" }])
  expect(screen.queryByTitle("YouTube player")).toBeNull()
  await user.click(button("Play YouTube video 1"))
  expect(frame()).toHaveAttribute("src", embedUrl(one, HOME))
  fireEvent.load(frame())
  expect(sent).toContain(HELLO)
  await says({ event: "onReady" })
  expect(sent).toContain(say("addEventListener", ["onStateChange"]))
  expect(sent).toContain(say("addEventListener", ["onError"]))
  await plays("Deep work mix")
  expect(button("Pause Deep work mix")).toBeInTheDocument()
  expect(screen.getByText("Playing: Deep work mix")).toBeInTheDocument()
})

it("listens to its own player only", async () => {
  const { user } = setup([one])
  await user.click(button("Play One"))
  await answers()
  await plays("A stranger")
  expect(screen.getByText("Playing: A stranger")).toBeInTheDocument()
  await says({ event: "onStateChange", info: 2 }, "https://example.com")
  await says({ event: "onStateChange", info: 2 }, YT, {})
  expect(button("Pause music")).toBeInTheDocument()
})

it("pauses and plays with M, and goes to the next with N", async () => {
  const { user } = setup([one, two])
  await user.keyboard("m")
  expect(frame()).toHaveAttribute("src", embedUrl(one, HOME))
  await answers()
  await plays("One")
  sent.length = 0
  await user.keyboard("m")
  expect(sent).toEqual([say("pauseVideo")])
  await says({ event: "onStateChange", info: 2 })
  expect(button("Play music")).toBeInTheDocument()
  expect(screen.getByText("Paused: One")).toBeInTheDocument()
  await user.keyboard("m")
  expect(sent).toEqual([say("pauseVideo"), say("playVideo")])
  await user.keyboard("n")
  expect(frame()).toHaveAttribute("src", embedUrl(two, HOME))
  await user.keyboard("{Meta>}m{/Meta}")
  expect(sent).toEqual([say("pauseVideo"), say("playVideo")])
})

it("moves on when a video ends, once for one ending, and around to the first", async () => {
  const { user } = setup([one, two, three])
  await user.click(button("Play Two"))
  await answers()
  await plays("Two")
  await says({ event: "infoDelivery", info: { playerState: 0 } })
  await says({ event: "onStateChange", info: 0 })
  expect(frame()).toHaveAttribute("src", embedUrl(three, HOME))
  await answers()
  await plays("Three")
  await says({ event: "onStateChange", info: 0 })
  expect(frame()).toHaveAttribute("src", embedUrl(one, HOME))
})

it("plays a lone video again when it ends", async () => {
  const { user } = setup([one])
  await user.click(button("Play One"))
  await answers()
  await plays("One")
  sent.length = 0
  await says({ event: "infoDelivery", info: { playerState: 0 } })
  await says({ event: "onStateChange", info: 0 })
  expect(sent).toEqual([say("seekTo", [0, true]), say("playVideo")])
  expect(frame()).toHaveAttribute("src", embedUrl(one, HOME))
})

it("inside a playlist Next is the player's own; at the playlist's end it moves on", async () => {
  const { user } = setup([list, one])
  await user.click(button("Play YouTube playlist 1"))
  expect(frame()).toHaveAttribute("src", embedUrl(list, HOME))
  await answers()
  await plays("First song", { playlist: ["a", "b"], playlistIndex: 0 })
  expect(names()).toEqual(["YouTube playlist 1", "One"])
  sent.length = 0
  await user.click(button("Next track"))
  expect(sent).toEqual([say("nextVideo")])
  await says({ event: "onStateChange", info: 0 })
  expect(frame()).toHaveAttribute("src", embedUrl(list, HOME))
  await plays("Second song", { playlist: ["a", "b"], playlistIndex: 1 })
  await says({ event: "onStateChange", info: 0 })
  expect(frame()).toHaveAttribute("src", embedUrl(one, HOME))
})

it("says why a video cannot play and tries the next, one round at most", async () => {
  const { user } = setup([one, two])
  await user.click(button("Play One"))
  await answers()
  await says({ event: "onError", info: 150 })
  expect(screen.getByRole("alert")).toHaveTextContent(
    "One cannot play here: its owner does not let it play outside YouTube."
  )
  expect(frame()).toHaveAttribute("src", embedUrl(two, HOME))
  await answers()
  await says({ event: "onError", info: 100 })
  expect(screen.getByRole("alert")).toHaveTextContent("Two cannot play here: it is gone or private.")
  expect(frame()).toHaveAttribute("src", embedUrl(two, HOME))
  await user.click(button("Play One"))
  expect(screen.queryByRole("alert")).toBeNull()
})

it("says so when YouTube never answers", () => {
  vi.useFakeTimers()
  try {
    setup([one])
    fireEvent.click(button("Play One"))
    fireEvent.load(frame())
    act(() => void vi.advanceTimersByTime(9_000))
    expect(screen.queryByRole("alert")).toBeNull()
    act(() => void vi.advanceTimersByTime(2_000))
    expect(screen.getByRole("alert")).toHaveTextContent("YouTube did not answer.")
    expect(sent.filter((text) => text === HELLO).length).toBeGreaterThan(30)
  } finally {
    vi.useRealTimers()
  }
})

it("loads the player anew when Play comes after YouTube did not answer", () => {
  vi.useFakeTimers()
  try {
    setup([one])
    fireEvent.click(button("Play One"))
    const dead = frame()
    fireEvent.load(dead)
    act(() => void vi.advanceTimersByTime(11_000))
    expect(screen.getByRole("alert")).toHaveTextContent("YouTube did not answer.")
    sent.length = 0
    fireEvent.click(button("Play One"))
    expect(screen.queryByRole("alert")).toBeNull()
    expect(frame()).not.toBe(dead)
    fireEvent.load(frame())
    expect(sent).toEqual([HELLO])
    void says({ event: "onReady" })
    void plays("One")
    expect(button("Pause music")).toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

it("takes the words back when YouTube answers late, and keeps that player", () => {
  vi.useFakeTimers()
  try {
    setup([one])
    fireEvent.click(button("Play One"))
    const late = frame()
    fireEvent.load(late)
    act(() => void vi.advanceTimersByTime(11_000))
    expect(screen.getByRole("alert")).toHaveTextContent("YouTube did not answer.")
    void says({ event: "onReady" })
    void plays("One")
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByText("Playing: One")).toBeInTheDocument()
    sent.length = 0
    fireEvent.click(button("Pause One"))
    expect(frame()).toBe(late)
    expect(sent).toEqual([say("pauseVideo")])
  } finally {
    vi.useRealTimers()
  }
})

it("starts a video that could not play from the top when M comes again", async () => {
  const { user } = setup([one])
  await user.click(button("Play One"))
  await answers()
  await says({ event: "onError", info: 150 })
  expect(screen.getByRole("alert")).toHaveTextContent("One cannot play here")
  const dead = frame()
  sent.length = 0
  await user.keyboard("m")
  expect(frame()).not.toBe(dead)
  expect(sent).toEqual([])
})

it("starts nothing when a player that could not play says it has ended", async () => {
  const { user } = setup([one])
  await user.click(button("Play One"))
  await answers()
  await says({ event: "onError", info: 150 })
  const dead = frame()
  sent.length = 0
  await says({ event: "onStateChange", info: 0 })
  expect(frame()).toBe(dead)
  expect(sent).toEqual([])
  expect(screen.getByRole("alert")).toHaveTextContent("One cannot play here")
})

it("keeps a playlist's player when one of its videos cannot play and the next one does", async () => {
  const { user } = setup([list])
  await user.click(button("Play YouTube playlist 1"))
  await answers()
  await says({ event: "onError", info: 150 })
  await plays("Second song", { playlist: ["a", "b"], playlistIndex: 1 })
  const live = frame()
  sent.length = 0
  await user.keyboard("m")
  expect(frame()).toBe(live)
  expect(sent).toEqual([say("pauseVideo")])
})

it("after a video that cannot play, says what plays now as well, until his next press", async () => {
  const { user } = setup([one, two])
  await user.click(button("Play One"))
  await answers()
  await says({ event: "onError", info: 150 })
  await answers()
  await plays("Two")
  expect(screen.getByRole("alert")).toHaveTextContent("One cannot play here")
  expect(screen.getByText("Playing: Two")).toBeInTheDocument()
  await user.click(button("Pause Two"))
  expect(screen.queryByRole("alert")).toBeNull()
})

it("says only why, not what was on, when a video cannot play and there is no other", async () => {
  const { user } = setup([one])
  await user.click(button("Play One"))
  await answers()
  await says({ event: "infoDelivery", info: { videoData: { title: "One" } } })
  expect(screen.getByText("Paused: One")).toBeInTheDocument()
  await says({ event: "onError", info: 150 })
  expect(screen.getByRole("alert")).toHaveTextContent("One cannot play here")
  expect(screen.queryByText(/^(Playing|Paused): /)).toBeNull()
})

it("gives a link that was removed and pasted again a player of its own", async () => {
  const { user } = setup([one])
  await user.click(button("Play One"))
  await answers()
  await plays("One")
  const old = frame()
  await user.click(button("Remove One"))
  await user.type(field(), "https://youtu.be/M7lc1UVf-VE{Enter}")
  await user.click(button("Play YouTube video 1"))
  expect(frame()).toHaveAttribute("src", embedUrl(one, HOME))
  expect(frame()).not.toBe(old)
  await answers()
  await plays("Deep work mix")
  expect(button("Pause music")).toBeInTheDocument()
})

it("does not hear the old player between a change of track and the new frame's arrival", async () => {
  const { user } = setup([one, two, three])
  await user.click(button("Play One"))
  await answers()
  await plays("One")
  await user.click(button("Play Two"))
  await says({ event: "onStateChange", info: 0 })
  expect(frame()).toHaveAttribute("src", embedUrl(two, HOME))
})

it("in a block: the same two keys, quiet for the boring break, and back after it", async () => {
  const { user } = setup([one])
  await inBlock(user)
  await user.keyboard("m")
  await answers()
  await plays("One")
  expect(button("Pause music")).toBeInTheDocument()
  sent.length = 0
  await user.keyboard("b")
  expect(sent).toEqual([say("pauseVideo")])
  await says({ event: "onStateChange", info: 2 })
  await user.click(button("Back to the step"))
  expect(sent).toEqual([say("pauseVideo"), say("playVideo")])
})

it("keeps the next break quiet when it starts before the player has said the music is back", async () => {
  const { user } = setup([one])
  await inBlock(user)
  await user.keyboard("m")
  await answers()
  await plays("One")
  await user.keyboard("b")
  await says({ event: "onStateChange", info: 2 })
  await user.click(button("Back to the step"))
  sent.length = 0
  // The player has been asked to play again and has not answered yet.
  await user.keyboard("b")
  expect(sent).toEqual([say("pauseVideo")])
  // Its late "playing" is stopped as it lands, and the music still comes back with the step.
  await says({ event: "onStateChange", info: 1 })
  expect(sent).toEqual([say("pauseVideo"), say("pauseVideo")])
  expect(button("Play music")).toBeInTheDocument()
  await says({ event: "onStateChange", info: 2 })
  await user.click(button("Back to the step"))
  expect(sent).toEqual([say("pauseVideo"), say("pauseVideo"), say("playVideo")])
})

it("keeps a break quiet when it starts while the first Play is still loading", async () => {
  const { user } = setup([one])
  await inBlock(user)
  await user.keyboard("m")
  await user.keyboard("b")
  sent.length = 0
  // The player arrives in the break and starts by itself, as it was asked to at Play.
  await answers()
  await plays("One")
  expect(sent).toContain(say("pauseVideo"))
  sent.length = 0
  await says({ event: "onStateChange", info: 2 })
  await user.click(button("Back to the step"))
  expect(sent).toEqual([say("playVideo")])
})

it("keeps the break quiet when the first track cannot play and gives way to the next", async () => {
  const { user } = setup([one, two])
  await inBlock(user)
  await user.keyboard("m")
  await user.keyboard("b")
  await answers()
  await says({ event: "onError", info: 150 })
  // Two is loaded in One's place, in a frame of its own, and starts by itself.
  sent.length = 0
  await answers()
  await plays("Two")
  expect(sent).toContain(say("pauseVideo"))
  expect(button("Play music")).toBeInTheDocument()
  sent.length = 0
  await says({ event: "onStateChange", info: 2 })
  await user.click(button("Back to the step"))
  expect(sent).toEqual([say("playVideo")])
})

it("keeps a break quiet when it starts between two videos of a playlist", async () => {
  const { user } = setup([list])
  await inBlock(user)
  await user.keyboard("m")
  await answers()
  await plays("First song", { playlist: ["a", "b"], playlistIndex: 0 })
  // The first video ends: the player goes on to the second by itself.
  await says({ event: "onStateChange", info: 0 })
  sent.length = 0
  await user.keyboard("b")
  expect(sent).toEqual([say("pauseVideo")])
  await plays("Second song", { playlistIndex: 1 })
  expect(sent).toEqual([say("pauseVideo"), say("pauseVideo")])
  expect(button("Play music")).toBeInTheDocument()
})

it("lets a press on the player itself start the music in a breathing break", async () => {
  const { user } = setup([one])
  await inBlock(user)
  await user.keyboard("m")
  await answers()
  await plays("One")
  await user.keyboard("b")
  await says({ event: "onStateChange", info: 2 })
  sent.length = 0
  await says({ event: "onStateChange", info: 1 })
  expect(sent).toEqual([])
  expect(button("Pause music")).toBeInTheDocument()
})

it("stays quiet after the break when he had paused it himself", async () => {
  const { user } = setup([one])
  await inBlock(user)
  await user.keyboard("m")
  await answers()
  await plays("One")
  await user.keyboard("m")
  await says({ event: "onStateChange", info: 2 })
  sent.length = 0
  await user.keyboard("b")
  await user.click(button("Back to the step"))
  expect(sent).toEqual([])
})

it("in a breathing break M brings the music back, and it stays on when the break ends", async () => {
  const { user } = setup([one])
  await inBlock(user)
  await user.keyboard("m")
  await answers()
  await plays("One")
  await user.keyboard("b")
  await says({ event: "onStateChange", info: 2 })
  sent.length = 0
  await user.keyboard("m")
  expect(sent).toEqual([say("playVideo")])
  await says({ event: "onStateChange", info: 1 })
  await user.click(button("Back to the step"))
  expect(sent).toEqual([say("playVideo")])
})

it("the spoken rest plays in the break in a player of its own, once, for 11 minutes, and the music's keys wait", async () => {
  const { user } = setup([one])
  await inBlock(user)
  await user.keyboard("m")
  await answers()
  await plays("One")
  await user.keyboard("b")
  await says({ event: "onStateChange", info: 2 })
  await user.click(button("NSDR"))
  expect(await screen.findByRole("heading", { level: 1, name: "11:00" })).toBeInTheDocument()
  const rest = screen.getByTitle<HTMLIFrameElement>("NSDR player")
  expect(rest).toHaveAttribute("src", embedUrl({ kind: "video", ref: "AKGrmY8OSHM" }, HOME))
  expect(screen.queryByRole("button", { name: "Play music" })).toBeNull()
  sent.length = 0
  await user.keyboard("m")
  await user.keyboard("n")
  expect(sent).toEqual([])
  // Its player answers, plays and ends, and is not started over.
  fireEvent.load(rest)
  await says({ event: "onReady" }, YT, restYt)
  await says({ event: "infoDelivery", info: { playerState: 1, videoData: { title: "NSDR, the video" } } }, YT, restYt)
  expect(screen.getByText("Playing: NSDR, the video")).toBeInTheDocument()
  restSent.length = 0
  await says({ event: "onStateChange", info: 0 }, YT, restYt)
  expect(restSent).toEqual([])
  // The music heard none of it, and comes back with the step.
  expect(sent).toEqual([])
  await user.click(button("Back to the step"))
  expect(screen.queryByTitle("NSDR player")).toBeNull()
  expect(sent).toEqual([say("playVideo")])
})

it("quiets the music when the voice starts over it, and bars its player while the voice speaks", async () => {
  const { user } = setup([one])
  await inBlock(user)
  await user.keyboard("m")
  await answers()
  await plays("One")
  await user.keyboard("b")
  await says({ event: "onStateChange", info: 2 })
  expect(frame().parentElement).not.toHaveAttribute("inert")
  // He brings the music back in the breathing break, then picks the voice.
  await user.keyboard("m")
  await says({ event: "onStateChange", info: 1 })
  sent.length = 0
  await user.click(button("NSDR"))
  expect(sent).toEqual([say("pauseVideo")])
  expect(frame().parentElement).toHaveAttribute("inert")
  await says({ event: "onStateChange", info: 2 })
  // Back to breathing: the player can be pressed again. Back at the step: the music returns.
  await user.click(button("Breathe"))
  expect(frame().parentElement).not.toHaveAttribute("inert")
  await user.click(button("Back to the step"))
  expect(sent).toEqual([say("pauseVideo"), say("playVideo")])
})

it("says why when the spoken rest cannot play", async () => {
  const { user } = setup()
  await inBlock(user)
  await user.keyboard("b")
  await user.click(await screen.findByRole("button", { name: "NSDR" }))
  fireEvent.load(screen.getByTitle("NSDR player"))
  await says({ event: "onReady" }, YT, restYt)
  await says({ event: "onError", info: 100 }, YT, restYt)
  expect(screen.getByRole("alert")).toHaveTextContent("NSDR cannot play here: it is gone or private.")
})

it("offers the spoken rest only where YouTube can play", async () => {
  const { user } = setup([], null)
  await inBlock(user)
  await user.keyboard("b")
  expect(await screen.findByRole("button", { name: "Rounds" })).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "NSDR" })).toBeNull()
})

it("shows no music in a block when the list is empty", async () => {
  const { user } = setup()
  await inBlock(user)
  expect(screen.queryByRole("button", { name: "Play music" })).toBeNull()
  await user.keyboard("m")
  expect(screen.queryByTitle("YouTube player")).toBeNull()
})

it("opened from disk it does not try: it says where music plays and offers to take the lines along", async () => {
  const { user } = setup([], null)
  await user.keyboard("1")
  await user.type(screen.getByRole("textbox", { name: "A line for today" }), "Finish the draft{Enter}")
  await away()
  await user.keyboard("4")
  expect(screen.getByText(/YouTube does not play in a page opened from disk/)).toBeInTheDocument()
  const link = screen.getByRole("link", { name: "Open the app with these lines and blocks" })
  expect(link.getAttribute("href")).toMatch(/^http:\/\/127\.0\.0\.1:47800\/#take=.*Finish%20the%20draft/)
  expect(screen.queryByRole("textbox", { name: "A YouTube link" })).toBeNull()
  await away()
  await user.keyboard("m")
  expect(screen.queryByTitle("YouTube player")).toBeNull()
})

it("renames a track, and keeps the name when the new one is empty", async () => {
  const { user } = setup([one])
  await user.click(button("Rename One"))
  const name = screen.getByRole("textbox", { name: "Name for One" })
  expect(name).toHaveFocus()
  await user.clear(name)
  await user.type(name, "Brown noise{Enter}")
  expect(names()).toEqual(["Brown noise"])
  expect(button("Rename Brown noise")).toHaveFocus()
  await user.click(button("Rename Brown noise"))
  await user.clear(screen.getByRole("textbox", { name: "Name for Brown noise" }))
  await user.keyboard("{Enter}")
  expect(names()).toEqual(["Brown noise"])
  await user.click(button("Rename Brown noise"))
  await user.type(screen.getByRole("textbox", { name: "Name for Brown noise" }), " and rain{Escape}")
  expect(names()).toEqual(["Brown noise"])
})

it("moves with the buttons and removes with an Undo", async () => {
  const { user } = setup([one, two])
  await user.click(button("Move Two up"))
  expect(names()).toEqual(["Two", "One"])
  await user.click(button("Remove Two"))
  expect(names()).toEqual(["One"])
  await user.click(button("Undo"))
  expect(names()).toEqual(["Two", "One"])
})

it("lists the music keys", async () => {
  const { user } = setup([one])
  await user.keyboard("?")
  expect(within(screen.getByRole("dialog", { name: "Keys" })).getByText("Music: play or pause, next track")).toBeInTheDocument()
})
