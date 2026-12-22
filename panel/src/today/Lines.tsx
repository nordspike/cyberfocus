import { ChevronDown, ChevronUp, GripVertical, Plus, X } from "lucide-react"
import { AnimatePresence, Reorder, useDragControls } from "motion/react"
import { useLayoutEffect, useRef, useState } from "react"
import type { FormEvent } from "react"

import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { LINE_MAX, LINES_MAX } from "@/state/reduce"
import type { Action, Line } from "@/state/types"

type Props = {
  lines: Line[]
  keys: boolean
  dispatch: (a: Action) => void
  notify: (text: string, undo?: () => void) => void
  /** Opens the question before a block. */
  onStart: () => void
}

type RowProps = {
  line: Line
  index: number
  count: number
  onTick: (done: boolean) => void
  onMove: (by: -1 | 1) => void
  onRemove: () => void
}

function Row({ line, index, count, onTick, onMove, onRemove }: RowProps) {
  const drag = useDragControls()
  const id = `line-${line.id}`
  return (
    <Reorder.Item
      value={line.id}
      layout="position"
      dragListener={false}
      dragControls={drag}
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className={cn(
        "relative flex items-center gap-2 border-b bg-background py-2 text-[1.25rem]",
        index === 0 && "text-[1.45rem] font-semibold"
      )}
    >
      {/* Dragging is for the pointer; the Move buttons do the same from the keyboard. */}
      <span
        aria-hidden="true"
        onPointerDown={(e) => drag.start(e)}
        className="grid size-8 flex-none cursor-grab touch-none place-items-center text-muted-foreground active:cursor-grabbing"
      >
        <GripVertical className="size-5" />
      </span>
      <Checkbox id={id} checked={line.done} onCheckedChange={(done) => onTick(done === true)} />
      <label
        htmlFor={id}
        className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", line.done && "text-muted-foreground line-through")}
      >
        {line.text}
      </label>
      <Button
        id={`${id}-up`}
        variant="ghost"
        size="icon"
        aria-label={`Move ${line.text} up`}
        disabled={index === 0}
        onClick={() => onMove(-1)}
      >
        <ChevronUp />
      </Button>
      <Button
        id={`${id}-down`}
        variant="ghost"
        size="icon"
        aria-label={`Move ${line.text} down`}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        <ChevronDown />
      </Button>
      <Button variant="ghost" size="icon" aria-label={`Remove ${line.text}`} onClick={onRemove}>
        <X />
      </Button>
    </Reorder.Item>
  )
}

type AddProps = { more: boolean; keys: boolean; onAdd: (text: string) => void; onStart: () => void }

function AddLine({ more, keys, onAdd, onStart }: AddProps) {
  const [text, setText] = useState("")
  const field = useRef<HTMLInputElement>(null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onAdd(text)
    setText("")
    field.current?.focus()
  }
  return (
    <form noValidate onSubmit={submit} className="mt-3 flex flex-wrap gap-2">
      <label htmlFor="line-new" className="sr-only">
        A line for today
      </label>
      <Input
        id="line-new"
        ref={field}
        value={text}
        onChange={(e) => setText(e.target.value)}
        // Enter on nothing means the lines are in: on to the block.
        onKeyDown={(e) => {
          if (e.key !== "Enter" || text || e.nativeEvent.isComposing) return
          e.preventDefault()
          onStart()
        }}
        maxLength={LINE_MAX}
        placeholder={more ? "Another line, or Enter to start a block" : "A line for today"}
        autoComplete="off"
        className="h-10 min-w-48 flex-1 text-base md:text-base"
      />
      <Button type="submit" variant="outline" size="lg">
        <Plus />
        Add the line
        {keys && <Kbd aria-hidden="true">L</Kbd>}
      </Button>
    </form>
  )
}

/** The day's three lines: tick, drag or move, remove with an Undo, and a field while there is room. */
export function Lines({ lines, keys, dispatch, notify, onStart }: Props) {
  const ids = lines.map((l) => l.id)
  // The field goes with the third line. The focus it held moves on to the block, not to nowhere.
  const had = useRef(lines.length)
  useLayoutEffect(() => {
    const filled = had.current < LINES_MAX && lines.length === LINES_MAX
    had.current = lines.length
    if (filled && document.activeElement === document.body) document.getElementById("start-block")?.focus()
  }, [lines.length])
  // After a move the same line keeps the focus, so a second press moves it again.
  const refocus = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!refocus.current) return
    document.getElementById(refocus.current)?.focus()
    refocus.current = null
  }, [lines])

  const move = (index: number, by: -1 | 1) => {
    const to = index + by
    const next = [...ids]
    ;[next[index], next[to]] = [next[to], next[index]]
    // At the top or the foot the pressed button goes grey, so the focus takes the other one.
    const stuck = by === -1 ? to === 0 : to === next.length - 1
    refocus.current = `line-${ids[index]}-${(by === -1) !== stuck ? "up" : "down"}`
    dispatch({ t: "line/order", ids: next })
  }

  const remove = (line: Line, at: number) => {
    dispatch({ t: "line/remove", id: line.id })
    notify("Removed.", () => dispatch({ t: "line/restore", line, at }))
  }

  return (
    <section aria-labelledby="h-lines">
      <h2 id="h-lines" className="text-lg font-semibold">
        Three lines
      </h2>
      <p className="mb-2 text-sm text-muted-foreground">The first is the deep one.</p>
      {lines.length === 0 ? (
        <p className="text-muted-foreground">No lines yet. Type the first one now.</p>
      ) : (
        <Reorder.Group
          as="ul"
          axis="y"
          values={ids}
          onReorder={(next: string[]) => dispatch({ t: "line/order", ids: next })}
          aria-labelledby="h-lines"
          className="border-t"
        >
          <AnimatePresence initial={false}>
            {lines.map((line, index) => (
              <Row
                key={line.id}
                line={line}
                index={index}
                count={lines.length}
                onTick={(done) => dispatch({ t: "line/tick", id: line.id, done })}
                onMove={(by) => move(index, by)}
                onRemove={() => remove(line, index)}
              />
            ))}
          </AnimatePresence>
        </Reorder.Group>
      )}
      {lines.length < LINES_MAX && (
        <AddLine
          more={lines.length > 0}
          keys={keys}
          onAdd={(text) => dispatch({ t: "line/add", text })}
          onStart={onStart}
        />
      )}
    </section>
  )
}
