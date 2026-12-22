/**
 * Nordspike's N, as nordspike.com draws it. `ui` is the weight the site uses from 16 to 64 px (its NordMark),
 * `hair` the brand weight for large sizes (its brand/ns-mark.svg). Each box is a square around the N's middle:
 * left, top, side.
 */
export const N = {
  ui: { box: [-1.57, -12.5, 65], d: "M0 0L4 0L4 40L0 40ZM57.86 -4.94L61.86 -4.94L61.86 40L57.86 40ZM0 0L6.81 0L61.86 40L55.06 40ZM0 -4.94L6.81 0L0 0ZM61.86 44.94L55.06 40L61.86 40ZM0 40L6.81 40L0 44.94ZM16.09 28.31L22.90 28.31L6.81 40L0 40ZM61.86 -4.94L61.86 -4.94L61.86 0.01L45.77 11.69L38.96 11.69ZM61.86 -0.94L37.56 -0.94L33.56 -4.94L61.86 -4.94Z" },
  hair: { box: [-2, -11.74, 63.48], d: "M0 0L2.6 0L2.6 40L0 40ZM56.88 -3.21L59.48 -3.21L59.48 40L56.88 40ZM0 0L4.42 0L59.48 40L55.06 40ZM0 -3.21L4.42 0L0 0ZM59.48 43.21L55.06 40L59.48 40ZM0 40L4.42 40L0 43.21ZM16.88 27.74L21.3 27.74L4.42 40L0 40ZM59.48 -3.21L59.48 0L42.6 12.26L38.18 12.26ZM59.48 -0.61L35.75 -0.61L33.15 -3.21L59.48 -3.21Z" },
} as const
