import { cn } from "@/lib/utils"

type FrameProps = {
  title: string
  src: string
  /** Each load gets a frame of its own: the same address asked for a second time would load nothing. */
  turn: number
  frame: (el: HTMLIFrameElement | null) => void
  onLoad: () => void
}

/** YouTube's own player, in a frame. YouTube asks that it stays in view and at least 200 pixels each way. */
export function PlayerFrame({ title, src, turn, frame, onLoad }: FrameProps) {
  return (
    <iframe
      key={turn}
      ref={frame}
      title={title}
      src={src}
      onLoad={onLoad}
      allow="autoplay; encrypted-media"
      referrerPolicy="strict-origin-when-cross-origin"
      className="size-full"
    />
  )
}

type Props = Omit<FrameProps, "title" | "src"> & {
  /** The player's address, or null before the first Play. */
  src: string | null
  /** The spoken rest is on: the music's player takes no presses, so the two never sound together. */
  barred: boolean
}

/**
 * The music's player: at the foot of the rail, or in the corner of a narrow window, and over the block too.
 * It is there only once something was played. Grey keeps the panel black and white.
 */
export function Dock({ src, barred, ...frame }: Props) {
  if (!src) return null
  return (
    <div
      inert={barred}
      className={cn(
        "pointer-events-auto fixed right-4 bottom-4 z-[60] size-[202px] overflow-hidden rounded-lg border bg-background grayscale transition-opacity wide:right-auto wide:bottom-[7.5rem] wide:left-[7px]",
        barred && "opacity-40"
      )}
    >
      <PlayerFrame title="YouTube player" src={src} {...frame} />
    </div>
  )
}
