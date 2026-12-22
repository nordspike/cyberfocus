import { render, screen } from "@testing-library/react"
import { expect, it } from "vitest"

import { App } from "./App"

it("shows one main heading, Today", () => {
  render(<App storage={null} />)
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1)
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Today")
})
