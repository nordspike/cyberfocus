import { expect, it } from "vitest"

import { brief, parts, whole, withoutPic, withPics } from "./text"

const A = `${"a".repeat(32)}.png`
const B = `${"b".repeat(32)}.jpg`

it("reads a note as text, picture, text, and always ends on a place to write", () => {
  expect(parts("")).toEqual([{ text: "" }])
  expect(parts("One\ntwo")).toEqual([{ text: "One\ntwo" }])
  expect(parts(`One\n![](${A})\ntwo\n\nthree\n![](${B})`)).toEqual([
    { text: "One" },
    { pic: A },
    { text: "two\n\nthree" },
    { pic: B },
    { text: "" },
  ])
  // A line that only looks like a picture is text.
  expect(parts("![](photo.png)\n![alt](x.png)")).toEqual([{ text: "![](photo.png)\n![alt](x.png)" }])
})

it("gives back the same text it was made of, whatever is written between the pictures", () => {
  for (const text of ["", "One", "\nOne\n", `![](${A})`, `One\n![](${A})\n![](${B})\ntwo`, `![](${A})\n\n\n![](${B})`, `x\n![](${A})\n\ny`]) {
    expect(whole(parts(text))).toBe(text)
  }
  // What he types into one part comes back as that part, so the caret stays where it is.
  for (const typed of ["", "a", "a\n", "\n", "\na"]) {
    const list = parts(`x\n![](${A})\ny\n![](${B})`)
    list[2] = { text: typed }
    expect(parts(whole(list))[2]).toEqual({ text: typed })
  }
})

it("names a note by its first line with words in it", () => {
  expect(brief("  Offer first  \n\nprice last\nthen silence")).toEqual({ title: "Offer first", more: "price last", words: "  offer first  \n\nprice last\nthen silence" })
  expect(brief(`![](${A})\nUnder the picture`)).toMatchObject({ title: "Under the picture", more: "" })
  expect(brief(`![](${A})`)).toMatchObject({ title: "Picture", more: "" })
  expect(brief(" \n")).toMatchObject({ title: "New note", more: "" })
})

it("puts a picture on a line of its own, at the caret or at the end", () => {
  expect(withPics("", [A])).toEqual({ text: `![](${A})`, part: 2 })
  expect(withPics("One\ntwo", [A])).toEqual({ text: `One\ntwo\n![](${A})`, part: 2 })
  // In the middle of a line the line is split; at a line's end or start no empty line is left behind.
  expect(withPics("One two", [A], { part: 0, pos: 3 }).text).toBe(`One\n![](${A})\n two`)
  expect(withPics("One\ntwo", [A], { part: 0, pos: 3 }).text).toBe(`One\n![](${A})\ntwo`)
  expect(withPics("One\ntwo", [A], { part: 0, pos: 4 }).text).toBe(`One\n![](${A})\ntwo`)
  // Two at once, into the text under a picture: the caret goes under the last one.
  expect(withPics(`x\n![](${A})\ny`, [B, A], { part: 2, pos: 1 })).toEqual({ text: `x\n![](${A})\ny\n![](${B})\n![](${A})`, part: 6 })
  // A place that is no longer there is the end.
  expect(withPics("One", [A], { part: 4, pos: 9 }).text).toBe(`One\n![](${A})`)
})

it("takes a picture out and leaves the text on both sides as one", () => {
  expect(withoutPic(`One\n![](${A})\ntwo`, 1)).toBe("One\ntwo")
  expect(withoutPic(`![](${A})`, 1)).toBe("")
  expect(withoutPic(`One\n![](${A})\n![](${B})\ntwo`, 3)).toBe(`One\n![](${A})\ntwo`)
  // Anything but a picture stays.
  expect(withoutPic("One", 0)).toBe("One")
})
