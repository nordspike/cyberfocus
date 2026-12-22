import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterAll, beforeAll, expect, it } from "vitest"

import { App } from "@/App"
import { memoryStorage } from "@/test/storage"

const start = new Date(2026, 11, 7, 10).getTime()
const STEP = "Write the three price lines"
const usual = window.matchMedia

beforeAll(() => {
  // This person has asked the system for less motion. The kit reads the answer once.
  window.matchMedia = (query: string) =>
    ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList
})
afterAll(() => {
  window.matchMedia = usual
})

it("shows the block's clocks as plain digits when less motion is asked for", async () => {
  const user = userEvent.setup()
  render(<App storage={memoryStorage()} clock={() => start} />)
  await user.click(screen.getByRole("button", { name: "Start a block" }))
  await user.type(screen.getByRole("textbox", { name: "I will" }), `${STEP}{Enter}{Enter}{Enter}`)
  const block = await screen.findByRole("dialog", { name: "Block" })
  await screen.findByRole("heading", { level: 1, name: STEP })
  const minutes = within(block).getByText("0 of 60 min")
  expect(minutes).not.toHaveClass("sr-only")
  expect(minutes).toHaveTextContent(/^0 of 60 min$/)
  await user.keyboard("b")
  expect(await screen.findByRole("heading", { level: 1, name: "5:00" })).toHaveTextContent(/^5:00$/)
})
