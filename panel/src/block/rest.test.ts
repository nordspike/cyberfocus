import { expect, it } from "vitest"

import { ROUND, rounds, slow } from "./rest"

const s = (n: number) => n * 1000

it("breathes slowly: in for 4 and out for 6, over and over", () => {
  expect(slow(0)).toMatchObject({ say: "In", count: "4", size: 1, over: 4, note: "" })
  expect(slow(s(3.9))).toMatchObject({ say: "In", count: "1" })
  expect(slow(s(4))).toMatchObject({ say: "Out", count: "6", over: 6 })
  expect(slow(s(4)).size).toBeLessThan(1)
  expect(slow(s(9))).toMatchObject({ say: "Out", count: "1" })
  expect(slow(s(10))).toMatchObject({ say: "In", count: "4" })
})

it("a round is thirty breaths, a minute with empty lungs, and one breath held full", () => {
  const five = s(300)
  expect(ROUND).toBe(197)
  expect(rounds(0, five)).toMatchObject({ say: "In", count: "1 of 30", size: 1, over: 2 })
  expect(rounds(s(2), five)).toMatchObject({ say: "Out", count: "1 of 30" })
  expect(rounds(s(118), five)).toMatchObject({ say: "Out", count: "30 of 30" })
  expect(rounds(s(120), five)).toMatchObject({ say: "Hold", count: "60" })
  expect(rounds(s(120), five).note).toContain("lungs empty")
  expect(rounds(s(179), five)).toMatchObject({ say: "Hold", count: "1" })
  expect(rounds(s(180), five)).toMatchObject({ say: "In", count: "", size: 1 })
  expect(rounds(s(181), five)).toMatchObject({ say: "In", count: "" })
  expect(rounds(s(182), five)).toMatchObject({ say: "Hold", count: "15", size: 1 })
  expect(rounds(s(182), five).note).toContain("lungs full")
  expect(rounds(s(196), five)).toMatchObject({ say: "Hold", count: "1" })
})

it("fits whole rounds into the break, and breathes slowly for what is left of it", () => {
  expect(rounds(0, s(300)).note).toContain("Round 1 of 1")
  expect(rounds(s(196), s(300)).note).toContain("Round 1 of 1")
  expect(rounds(s(197), s(300))).toMatchObject({ say: "In", count: "4", note: "The round is done: slow breaths now." })
  expect(rounds(s(197), s(600)).note).toContain("Round 2 of 3")
  expect(rounds(s(591), s(600)).note).toBe("The rounds are done: slow breaths now.")
  expect(rounds(0, s(120))).toMatchObject({ say: "In", count: "4", note: "Too short for a round: slow breaths." })
})
