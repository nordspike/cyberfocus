// A note is plain text. A picture in it is a line of its own that names the picture's file, so the note stays
// one text the program keeps, and the screen shows it as text, picture, text.

export type Part = { text: string } | { pic: string }
export const isPic = (p: Part): p is { pic: string } => "pic" in p

const LINE = /^!\[\]\(([0-9a-f]{32}\.(?:png|jpg|gif|webp))\)$/
const textOf = (p: Part | undefined) => (p && !isPic(p) ? p.text : "")

/** The note as it is shown. It begins and ends with text, and has text between two pictures: always a place to write. */
export function parts(text: string): Part[] {
  const out: Part[] = []
  let lines: string[] = []
  for (const line of text.split("\n")) {
    const pic = LINE.exec(line)?.[1]
    if (!pic) {
      lines.push(line)
      continue
    }
    out.push({ text: lines.join("\n") }, { pic })
    lines = []
  }
  out.push({ text: lines.join("\n") })
  return out
}

/** The parts as one text again. A text part with nothing in it takes no line. */
export const whole = (list: Part[]) => list.flatMap((p) => (isPic(p) ? [`![](${p.pic})`] : p.text === "" ? [] : [p.text])).join("\n")

/** What the list says of a note: its first line with words in it, the next one, and all its words for a search. */
export function brief(text: string): { title: string; more: string; words: string } {
  const lines = text.split("\n")
  const own = lines.filter((l) => !LINE.test(l))
  const said = own.map((l) => l.trim()).filter(Boolean)
  return { title: said[0] ?? (own.length < lines.length ? "Picture" : "New note"), more: said[1] ?? "", words: own.join("\n").toLowerCase() }
}

/**
 * The text with pictures put in, each on a line of its own: at a place inside one text part, or at the end.
 * `part` is the text under the last of them, where the caret goes.
 */
export function withPics(text: string, names: string[], at?: { part: number; pos: number }): { text: string; part: number } {
  const list = parts(text)
  const there = at !== undefined && list[at.part] !== undefined && !isPic(list[at.part])
  const i = there ? at.part : list.length - 1
  const t = textOf(list[i])
  const pos = there ? Math.min(at.pos, t.length) : t.length
  // The picture's own line brings the line break on either side of the place.
  const after = t.slice(pos).replace(/^\n/, "")
  const added = names.flatMap((pic, k): Part[] => [{ pic }, { text: k === names.length - 1 ? after : "" }])
  list.splice(i, 1, { text: t.slice(0, pos).replace(/\n$/, "") }, ...added)
  return { text: whole(list), part: i + 2 * names.length }
}

/** The text without the picture that is its k-th part: the text on both sides becomes one. */
export function withoutPic(text: string, k: number): string {
  const list = parts(text)
  if (!list[k] || !isPic(list[k])) return text
  list.splice(k - 1, 3, { text: [textOf(list[k - 1]), textOf(list[k + 1])].filter(Boolean).join("\n") })
  return whole(list)
}
