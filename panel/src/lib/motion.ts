/** Whether this person asked the system for less motion. */
export const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true

const FROM = { row: { opacity: 0, y: -4 }, chip: { opacity: 0, scale: 0.9 }, modal: { opacity: 0, scale: 0.96 } }

/**
 * How a list's row or chip, or the check-in's question, comes and goes (transitions.dev: list row enter and exit,
 * chip add and remove, modal open and close). A row leaves to the side. Where less motion is asked for, nothing moves.
 */
export function soft(kind: keyof typeof FROM) {
  const from = FROM[kind]
  return {
    initial: from,
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: kind === "row" ? { opacity: 0, x: 8 } : from,
    transition: { duration: still() ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] as const },
  }
}
