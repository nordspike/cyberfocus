import { useCallback, useMemo, useState } from "react"

import { browserStorage } from "@/state/useStore"

const KEY = "deep-focus.rail"

/** Whether the rail is narrowed to its icons, kept on this computer. A failed write still narrows it for now. */
export function useSlim(storage?: Storage | null): [boolean, () => void] {
  const store = useMemo(() => (storage === undefined ? browserStorage() : storage), [storage])
  const [slim, setSlim] = useState(() => {
    try {
      return store?.getItem(KEY) === "slim"
    } catch {
      return false
    }
  })
  const flip = useCallback(() => {
    setSlim((was) => {
      try {
        if (was) store?.removeItem(KEY)
        else store?.setItem(KEY, "slim")
      } catch {
        // Not kept: the rail is as he set it until the page is loaded anew.
      }
      return !was
    })
  }, [store])
  return [slim, flip]
}
