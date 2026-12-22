import { expect, it } from "vitest"

import { MIN } from "@/lib/time"

import { blockMinutes, finishBlock, isLeftOpen, setBreak, showView, startBlock, tickBlock, writeStep } from "./block"

const t = new Date(2026, 11, 7, 10).getTime()
const m = (n: number) => t + n * MIN
const begin = (goal = "Write the three price lines") => startBlock(goal, t)!
const atMark = () => tickBlock(begin(), m(60))

it("refuses a step under four characters", () => {
  expect(startBlock("abc", t)).toBeNull()
  expect(startBlock("  a  b ", t)).toBeNull()
  expect(startBlock(" abcd ", t)?.goal).toBe("abcd")
})

it("starts at 60 minutes on one step", () => {
  expect(begin()).toEqual({
    goal: "Write the three price lines",
    started: t,
    t0: t,
    len: 60,
    asked: false,
    steps: 1,
    breaks: 0,
    view: "work",
    writeAt: null,
    breakEnd: null,
    endAt: null,
  })
})

it("takes a pasted step as one line of at most 120 characters", () => {
  expect(begin("Write the\nthree   price lines").goal).toBe("Write the three price lines")
  expect(begin("x".repeat(300)).goal).toHaveLength(120)
})

it("counts whole minutes, and leaves the work view alone before the mark", () => {
  const b = begin()
  expect(blockMinutes(b, m(12) + 59_000)).toBe(12)
  expect(blockMinutes(b, t - 5 * MIN)).toBe(0)
  expect(tickBlock(b, m(59))).toBe(b)
})

it("asks once at the length mark and waits there", () => {
  const b = atMark()
  expect(b.view).toBe("more")
  expect(b.asked).toBe(true)
  expect(blockMinutes(b, m(200))).toBe(60)
  expect(tickBlock(b, m(200))).toBe(b)
})

it("one more goes on from the mark and adds 15 minutes", () => {
  const b = writeStep(tickBlock(begin(), m(100)), "one small thing", m(100))
  expect(b).toMatchObject({ view: "work", len: 75, asked: false, goal: "one small thing", steps: 2, started: t })
  expect(blockMinutes(b, m(100))).toBe(60)
  expect(blockMinutes(b, m(105))).toBe(65)
  expect(tickBlock(b, m(114)).view).toBe("work")
  expect(tickBlock(b, m(115)).view).toBe("more")
})

it("one more with no text keeps the step", () => {
  expect(writeStep(atMark(), "  ", m(60))).toMatchObject({ goal: "Write the three price lines", steps: 1, len: 75 })
})

it("a rewrite takes the new words, and an empty one keeps the step", () => {
  const w = showView(begin(), "write", m(10))
  expect(w).toMatchObject({ view: "write", writeAt: m(10) })
  expect(writeStep(w, "  Write the first\nprice line ", m(11))).toMatchObject({
    view: "work",
    goal: "Write the first price line",
    steps: 2,
    len: 60,
    writeAt: null,
  })
  expect(writeStep(w, "   ", m(11))).toMatchObject({ view: "work", goal: "Write the three price lines", steps: 1 })
})

it("a break is 5 minutes, or 2 or 10, and is counted once", () => {
  const br = showView(begin(), "break", m(20))
  expect(br).toMatchObject({ view: "break", breaks: 1, breakEnd: m(25) })
  expect(setBreak(br, 2, m(21)).breakEnd).toBe(m(23))
  expect(setBreak(br, 10, m(21))).toMatchObject({ breaks: 1, breakEnd: m(31) })
  expect(showView(br, "work", m(26))).toMatchObject({ view: "work", breakEnd: null })
})

it("a break is as long as its rest: 5 minutes of breathing or of rounds, 11 for the spoken rest", () => {
  expect(showView(begin(), "break", m(20), "breathe").breakEnd).toBe(m(25))
  expect(showView(begin(), "break", m(20), "rounds").breakEnd).toBe(m(25))
  expect(showView(begin(), "break", m(20), "nsdr").breakEnd).toBe(m(31))
})

it("changes a break's length only during a break", () => {
  const b = begin()
  expect(setBreak(b, 2, m(1))).toBe(b)
})

it("never records more than its length", () => {
  expect(finishBlock(begin(), m(500), "wired").min).toBe(60)
})

it("records a block under the day and the moment it truly started", () => {
  const b = writeStep(tickBlock(begin(), m(200)), "", m(200))
  expect(b.t0).toBe(m(140))
  expect(finishBlock(b, m(205), "clear and quiet")).toEqual({
    day: "2026-12-07",
    started: t,
    min: 65,
    steps: 1,
    breaks: 0,
    end: "clear and quiet",
    goal: b.goal,
    ended: m(205),
    len: 75,
  })
})

it("ends where its clock stood: at End when it was pressed, at the mark once that was reached", () => {
  const early = showView(begin(), "end", m(20))
  expect(finishBlock(early, m(23), "wired").ended).toBe(m(20))
  const waiting = tickBlock(begin(), m(75))
  expect(finishBlock(waiting, m(300), "left open").ended).toBe(m(60))
  const late = showView(tickBlock(begin(), m(75)), "end", m(80))
  expect(finishBlock(late, m(81), "clear and quiet").ended).toBe(m(60))
})

it("goes back to the question, not to work, once the mark has passed", () => {
  const end = showView(atMark(), "end", m(61))
  expect(end.view).toBe("end")
  expect(showView(end, "work", m(62)).view).toBe("more")
})

it("reaches the mark when the work view comes back late from a break", () => {
  const back = showView(showView(begin(), "break", m(55)), "work", m(90))
  expect(tickBlock(back, m(90)).view).toBe("more")
})

it("is left open once the clock has stood more than an hour past the mark", () => {
  expect(isLeftOpen(begin(), m(120))).toBe(false)
  expect(isLeftOpen(begin(), m(121))).toBe(true)
  expect(isLeftOpen(atMark(), m(121))).toBe(true)
  const extended = writeStep(atMark(), "", m(100))
  expect(isLeftOpen(extended, m(121))).toBe(false)
})

it("changes nothing when asked for the view it is already on, so a second click counts no second break", () => {
  const br = showView(begin(), "break", m(20))
  expect(showView(br, "break", m(21))).toBe(br)
  const end = showView(begin(), "end", m(20))
  expect(showView(end, "end", m(21))).toBe(end)
})

it("takes a written step only from the write view or the question", () => {
  const b = begin()
  expect(writeStep(b, "Another step", m(5))).toBe(b)
  const br = showView(b, "break", m(5))
  expect(writeStep(br, "Another step", m(6))).toBe(br)
})

it("stops the clock where End is pressed, while the question waits", () => {
  const asked = showView(begin(), "end", m(10))
  expect(blockMinutes(asked, m(35))).toBe(10)
  expect(finishBlock(asked, m(35), "wired").min).toBe(10)
})

it("lets the clock run on when the block is not done yet", () => {
  const back = showView(showView(begin(), "end", m(10)), "work", m(12))
  expect(back.view).toBe("work")
  expect(blockMinutes(back, m(20))).toBe(20)
})

it("leaves a break and the write view alone at the mark, and asks once the work view is back", () => {
  const onBreak = showView(begin(), "break", m(58))
  expect(tickBlock(onBreak, m(61))).toBe(onBreak)
  const writing = showView(begin(), "write", m(59))
  expect(tickBlock(writing, m(61))).toBe(writing)
  expect(tickBlock(showView(onBreak, "work", m(62)), m(62)).view).toBe("more")
})

it("starts a block of the length asked for, marked as started through the ritual, and files only the mark", () => {
  const b = startBlock("Write the three price lines", t, { len: 25, ritual: true, first: "Open the sheet, one line" })!
  expect(b.len).toBe(25)
  expect(b.ritual).toBe(true)
  expect(b.first).toBe("Open the sheet, one line")
  // A length outside what a block can be is brought inside it.
  expect(startBlock("Write the three price lines", t, { len: 2 })!.len).toBe(10)
  expect(startBlock("Write the three price lines", t, { len: 900 })!.len).toBe(180)
  const filed = finishBlock(b, t + 25 * 60_000, "clear and quiet")
  expect(filed.ritual).toBe(true)
  expect(filed.min).toBe(25)
  // The two-minute start stays on this computer: it is in no record, so in no report.
  expect(JSON.stringify(filed)).not.toContain("Open the sheet")
  expect(finishBlock(begin(), t, "wired").ritual).toBeUndefined()
})
