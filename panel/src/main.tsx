import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import "./motion.css"
import { App, pageAsk } from "./App.tsx"
import { CheckinWindow } from "./checkin/Checkin.tsx"
import { settle, take } from "./state/carry.ts"
import type { Carried } from "./state/carry.ts"

// An old copy opened from disk can hand its lines over in the address. They are taken once, then the address is clean.
let store: Storage | null = null
try {
  store = window.localStorage
} catch {
  // No storage: the panel says so itself.
}
const carried = take(store, window.location.hash)
if (carried) window.history.replaceState(null, "", window.location.pathname + window.location.search)

const show = (carried: Carried) =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App carried={carried} />
    </StrictMode>
  )
// What the program kept is taken up before the first look. It gets a second and a half: the panel opens either way.
// The program opens the check-in's question in a small window at an address of its own: that window is the question alone.
if (window.location.pathname === "/checkin") createRoot(document.getElementById("root")!).render(<CheckinWindow ask={pageAsk()} />)
else void (carried ? Promise.resolve(carried) : settle(store, pageAsk(), Date.now())).then(show)
