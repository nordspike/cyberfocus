import { useRef } from "react"

/**
 * Our dialogs open from a key or from a plain button, so the kit has no trigger to go back to.
 * This keeps what had the focus when a dialog opened and hands it back when the dialog closes.
 */
export function useOpener() {
  const opener = useRef<HTMLElement | null>(null)
  return {
    keep: () => {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    },
    giveBack: (e: Event) => {
      e.preventDefault()
      if (opener.current?.isConnected) opener.current.focus()
    },
  }
}
