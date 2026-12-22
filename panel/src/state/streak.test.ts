import { expect, it } from "vitest"

import { counts, missedYesterday, streak } from "./streak"
import type { BlockRecord, EndWord } from "./types"

// Wednesday 9 December 2026, noon.
const now = new Date(2026, 11, 9, 12).getTime()
const rec = (day: string, min: number, end: EndWord = "clear and quiet", len?: number): BlockRecord => ({
  day,
  started: 0,
  min,
  steps: 1,
  breaks: 0,
  end,
  ...(len !== undefined && { len }),
})

it("counts this week's finished blocks and the days in a row that had one", () => {
  const blocks = [
    rec("2026-12-06", 60), // Sunday, last week
    rec("2026-12-07", 60),
    rec("2026-12-08", 30, "wired"),
    rec("2026-12-09", 60),
    rec("2026-12-09", 40, "ended early"),
  ]
  expect(streak(blocks, now)).toEqual({ week: 3, days: 4 })
  expect(streak([rec("2026-12-07", 60), rec("2026-12-09", 60)], now)).toEqual({ week: 2, days: 1 })
  expect(streak([], now)).toEqual({ week: 0, days: 0 })
})

it("says yesterday was missed when it had no block of 25 minutes, once there is a block before it", () => {
  expect(missedYesterday([], now)).toBe(false)
  expect(missedYesterday([rec("2026-12-07", 60)], now)).toBe(true)
  expect(missedYesterday([rec("2026-12-07", 60), rec("2026-12-08", 20)], now)).toBe(true)
  expect(missedYesterday([rec("2026-12-07", 60), rec("2026-12-08", 25, "wired")], now)).toBe(false)
  // A block only today: nothing was missed before it.
  expect(missedYesterday([rec("2026-12-09", 60)], now)).toBe(false)
})

it("counts a block of 25 minutes or one that reached its own mark, and no shorter stop", () => {
  expect(counts(rec("2026-12-09", 25))).toBe(true)
  expect(counts(rec("2026-12-09", 24))).toBe(false)
  expect(counts(rec("2026-12-09", 1))).toBe(false)
  // A block of 10 minutes that ran its 10.
  expect(counts(rec("2026-12-09", 10, "wired", 10))).toBe(true)
  expect(counts(rec("2026-12-09", 9, "wired", 10))).toBe(false)
})

it("leaves short stops out of the streak and out of a kept day", () => {
  expect(streak([rec("2026-12-08", 60), rec("2026-12-09", 1)], now)).toEqual({ week: 1, days: 0 })
  expect(streak([rec("2026-12-08", 60), rec("2026-12-09", 1), rec("2026-12-09", 25)], now)).toEqual({ week: 2, days: 2 })
  expect(missedYesterday([rec("2026-12-07", 60), rec("2026-12-08", 10, "wired", 10)], now)).toBe(false)
  expect(missedYesterday([rec("2026-12-07", 60), rec("2026-12-08", 10, "ended early", 60)], now)).toBe(true)
})
