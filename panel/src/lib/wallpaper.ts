import { saveBlob } from "@/lib/file"
import { N } from "@/lib/n"

/** Makes the wallpaper for a screen of that many pixels and hands it over as a file. Tests pass their own. */
export type Wallpaper = (width: number, height: number) => Promise<void>

// The side of the N's box, as a share of the screen's shorter side.
const SHARE = 0.17

/** A black picture with Nordspike's N in the middle, as a PNG named after its size. */
export const wallpaper: Wallpaper = (width, height) =>
  new Promise((done, fail) => {
    const canvas = Object.assign(document.createElement("canvas"), { width, height })
    const pen = canvas.getContext("2d")
    if (!pen) return fail(new Error("no canvas"))
    pen.fillStyle = "#000"
    pen.fillRect(0, 0, width, height)
    const [left, top, side] = N.hair.box
    const scale = (Math.min(width, height) * SHARE) / side
    pen.setTransform(scale, 0, 0, scale, width / 2 - (left + side / 2) * scale, height / 2 - (top + side / 2) * scale)
    pen.fillStyle = "#fff"
    pen.fill(new Path2D(N.hair.d))
    canvas.toBlob((blob) => {
      if (!blob) return fail(new Error("no picture"))
      saveBlob(`nordspike-n-${width}x${height}.png`, blob)
      done()
    }, "image/png")
  })
