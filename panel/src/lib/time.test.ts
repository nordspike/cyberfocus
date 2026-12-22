import { expect, it } from "vitest"

import { breath, cleanText, dateLabel, dayKey, MIN, mmss, plural, pluralOrNo } from "./time"

it("writes a countdown as minutes and seconds, rounded up, never below zero", () => {
  expect(mmss(5 * MIN)).toBe("5:00")
  expect(mmss(59_001)).toBe("1:00")
  expect(mmss(1)).toBe("0:01")
  expect(mmss(0)).toBe("0:00")
  expect(mmss(-5)).toBe("0:00")
})

it("counts one slow breath: in for 3, hold for 2, out for 10", () => {
  expect(breath(0)).toBe("In · 3")
  expect(breath(2999)).toBe("In · 1")
  expect(breath(3000)).toBe("Hold · 2")
  expect(breath(4999)).toBe("Hold · 1")
  expect(breath(5000)).toBe("Out · 10")
  expect(breath(14_999)).toBe("Out · 1")
  expect(breath(15_000)).toBe("Write it")
})

it("names amounts in plain words", () => {
  expect(plural(1, "minute")).toBe("1 minute")
  expect(plural(42, "minute")).toBe("42 minutes")
  expect(plural(0, "step")).toBe("0 steps")
  expect(pluralOrNo(0, "break")).toBe("no breaks")
  expect(pluralOrNo(1, "break")).toBe("1 break")
})

it("cleans typed and pasted text: one space between words, no line breaks, a hard cap", () => {
  expect(cleanText("  Call\n the   barber ", 80)).toBe("Call the barber")
  expect(cleanText("\t\n ", 80)).toBe("")
  expect(cleanText("x".repeat(90), 80)).toHaveLength(80)
  expect(cleanText("ab ".repeat(40), 80)).toBe("ab ".repeat(26) + "ab")
})

it("keys a day by the local date and labels it for the header", () => {
  const monday = new Date(2026, 11, 7, 10).getTime()
  expect(dayKey(monday)).toBe("2026-12-07")
  expect(dayKey(new Date(2026, 0, 3, 23, 59).getTime())).toBe("2026-01-03")
  expect(dateLabel(monday)).toBe("Monday 7 December, 10:00")
  expect(dateLabel(new Date(2026, 11, 12, 0, 5).getTime())).toBe("Saturday 12 December, 00:05")
})
