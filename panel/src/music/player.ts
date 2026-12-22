import type { Found } from "@/state/link"

/** The player's host: YouTube's own, in the mode that sets no cookies until something plays. */
export const YT = "https://www.youtube-nocookie.com"

export function embedUrl(t: Found, origin: string): string {
  // disablekb: the player's own keys are off, or an M pressed after a click on the player would mute it and the panel would not know.
  const tail = `enablejsapi=1&playsinline=1&rel=0&disablekb=1&autoplay=1&origin=${encodeURIComponent(origin)}`
  return t.kind === "list" ? `${YT}/embed/videoseries?list=${t.ref}&${tail}` : `${YT}/embed/${t.ref}?${tail}`
}

// The player is spoken to in messages, so no script of YouTube's runs in this page.
export const HELLO = JSON.stringify({ event: "listening", id: 1, channel: "widget" })
export const say = (func: string, args: unknown[] = []) => JSON.stringify({ event: "command", func, args })

/** What one message from the player tells: its state (1 plays, 2 is paused, 0 has ended), the title, the place in a playlist, or an error. */
export type Heard = { ready?: true; state?: number; title?: string; index?: number; count?: number; error?: number }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)

export function hear(data: unknown): Heard | null {
  let m = data
  if (typeof m === "string") {
    try {
      m = JSON.parse(m)
    } catch {
      return null
    }
  }
  if (!isObject(m)) return null
  if (m.event === "onReady") return { ready: true }
  if (m.event === "onStateChange") return isCount(m.info) ? { state: m.info } : null
  if (m.event === "onError") return isCount(m.info) ? { error: m.info } : null
  if ((m.event !== "infoDelivery" && m.event !== "initialDelivery") || !isObject(m.info)) return null
  const { playerState, videoData, playlistIndex, playlist } = m.info
  const heard: Heard = {}
  if (isCount(playerState)) heard.state = playerState
  if (isObject(videoData) && typeof videoData.title === "string" && videoData.title) heard.title = videoData.title
  if (isCount(playlistIndex)) heard.index = playlistIndex
  if (Array.isArray(playlist)) heard.count = playlist.length
  return Object.keys(heard).length ? heard : null
}
