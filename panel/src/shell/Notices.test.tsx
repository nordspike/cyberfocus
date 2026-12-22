import { act, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { Notices } from "./Notices"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it("lets a notice go after 6 seconds", () => {
  const onDone = vi.fn()
  render(<Notices items={[{ id: 1, text: "Saved." }]} onDone={onDone} />)
  expect(screen.getByRole("status")).toHaveTextContent("Saved.")
  act(() => void vi.advanceTimersByTime(5999))
  expect(onDone).not.toHaveBeenCalled()
  act(() => void vi.advanceTimersByTime(1))
  expect(onDone).toHaveBeenCalledWith(1)
})

it("keeps a notice with Undo for 10 seconds", () => {
  const onDone = vi.fn()
  render(<Notices items={[{ id: 2, text: "Removed.", undo: () => {} }]} onDone={onDone} />)
  act(() => void vi.advanceTimersByTime(9999))
  expect(onDone).not.toHaveBeenCalled()
  act(() => void vi.advanceTimersByTime(1))
  expect(onDone).toHaveBeenCalledWith(2)
})
