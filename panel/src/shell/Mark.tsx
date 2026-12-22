import { N } from "@/lib/n"

/** The app's mark: Nordspike's N. */
export function Mark({ className }: { className?: string }) {
  const [left, top, side] = N.ui.box
  return (
    <svg viewBox={`${left} ${top} ${side} ${side}`} fill="currentColor" aria-hidden="true" data-slot="mark" className={className}>
      <path d={N.ui.d} />
    </svg>
  )
}
