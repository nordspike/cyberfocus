import { expect, it } from "vitest"

import { cap, onMac } from "./keys"

it("tells a Mac keyboard from the others by what the browser says", () => {
  expect(onMac("MacIntel")).toBe(true)
  expect(onMac("iPhone")).toBe(true)
  expect(onMac("Win32")).toBe(false)
  expect(onMac("Linux x86_64")).toBe(false)
  expect(onMac("")).toBe(false)
})

it("names a key the way that keyboard prints it", () => {
  expect(cap("Esc", true)).toBe("esc")
  expect(cap("Esc", false)).toBe("Esc")
  expect(cap("B", true)).toBe("B")
  expect(cap("?", false)).toBe("?")
})
