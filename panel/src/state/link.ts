/** What a YouTube link points at: one video, or a playlist. */
export type Found = { kind: "video" | "list"; ref: string }

const HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtube-nocookie.com"]
const BY_PATH = ["embed", "live", "shorts"]
const VIDEO = /^[\w-]{11}$/
const LIST = /^[\w-]{12,64}$/

/** Reads a pasted link. Anything that is not a YouTube video or playlist is null. */
export function parseLink(raw: string): Found | null {
  const text = raw.trim()
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (!HOSTS.includes(url.hostname)) return null
  const [first, second] = url.pathname.split("/").filter(Boolean)
  const id =
    url.hostname === "youtu.be"
      ? first
      : first === "watch"
        ? url.searchParams.get("v")
        : BY_PATH.includes(first)
          ? second
          : null
  const video = id && VIDEO.test(id) ? id : null
  const list = url.searchParams.get("list")
  // YouTube's own mixes (RD…) are made for one viewer and play nowhere else: the video is taken instead.
  if (list && LIST.test(list) && !(list.startsWith("RD") && video)) return { kind: "list", ref: list }
  return video ? { kind: "video", ref: video } : null
}

/**
 * Every YouTube link in a pasted text, each once, in the order they stand:
 * on lines of their own, between other words, or run together, as a one-line field leaves them.
 */
export function parseLinks(raw: string): Found[] {
  const found: Found[] = []
  for (const piece of raw.split(/\s+|(?=https?:\/\/)/i)) {
    // Chats and mail wrap a link in brackets or quotes, and a sentence ends on it.
    const one = parseLink(piece.replace(/^[<("'[]+|[>)"'\].,;!?]+$/g, ""))
    if (one && !found.some((f) => f.kind === one.kind && f.ref === one.ref)) found.push(one)
  }
  return found
}
