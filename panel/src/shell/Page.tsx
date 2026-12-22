import { motion } from "motion/react"
import type { ReactNode } from "react"

/** A screen: its one title, which takes the focus after a move, and what is under it. */
export function Page({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      className="grid gap-6"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 tabIndex={-1} className="text-2xl font-semibold tracking-[-0.01em]">
          {title}
        </h1>
        {aside && <p className="text-muted-foreground">{aside}</p>}
      </header>
      {children}
    </motion.div>
  )
}

/** What a screen says in place of its content when the program is not there to ask. */
export function Absent({ reach, what }: { reach: "none" | "down" | "wait" | "up"; what: string }) {
  if (reach === "none") {
    return <p className="text-muted-foreground">This page is not served by the Deep Focus app, so there is no {what} here.</p>
  }
  if (reach === "down") {
    return (
      <p role="alert">Deep Focus does not answer. Open the Deep Focus app again, then reload this page.</p>
    )
  }
  return <p className="text-muted-foreground">Asking Deep Focus.</p>
}
