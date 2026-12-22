import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { MotionGlobalConfig } from "motion/react"
import { afterEach } from "vitest"

// Movement is decoration: tests look at what is on screen once it has settled.
MotionGlobalConfig.skipAnimations = true

afterEach(() => {
  cleanup()
  document.documentElement.className = "dark"
  document.title = ""
  window.location.hash = ""
})

// jsdom has neither of these, and the kit asks for both.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList
}
if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}
