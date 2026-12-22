import { useCallback, useMemo, useState } from "react"

import { browserStorage } from "@/state/useStore"

const KEY = "deep-focus.sound"

/** The chime at a block's end: on or off, and how loud. Kept on this computer. */
export type Sound = { on: boolean; volume: number }
export const SOUND: Sound = { on: true, volume: 0.6 }

export function useSound(storage?: Storage | null): [Sound, (s: Sound) => void] {
  const store = useMemo(() => (storage === undefined ? browserStorage() : storage), [storage])
  const [sound, setSound] = useState<Sound>(() => {
    try {
      const v = JSON.parse(store?.getItem(KEY) ?? "null") as Partial<Sound> | null
      return {
        on: typeof v?.on === "boolean" ? v.on : SOUND.on,
        volume: typeof v?.volume === "number" && v.volume >= 0 && v.volume <= 1 ? v.volume : SOUND.volume,
      }
    } catch {
      return SOUND
    }
  })
  const set = useCallback(
    (s: Sound) => {
      setSound(s)
      try {
        store?.setItem(KEY, JSON.stringify(s))
      } catch {
        // Not kept: it holds until the page is loaded anew.
      }
    },
    [store]
  )
  return [sound, set]
}
