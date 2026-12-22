export const SCREENS = ["today", "week", "blocking", "music", "notes", "tasks", "settings", "guide"] as const
export type Screen = (typeof SCREENS)[number]

export const NAMES: Record<Screen, string> = {
  today: "Today",
  week: "Week",
  blocking: "Blocking",
  music: "Music",
  notes: "Notes",
  tasks: "Tasks",
  settings: "Settings",
  guide: "Guide",
}

/** The screen an address names. Anything else, "#block" too, is Today. */
export const screenOf = (hash: string): Screen => SCREENS.find((s) => hash === `#${s}`) ?? "today"
