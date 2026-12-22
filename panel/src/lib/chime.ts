/** Plays the end of a block's chime at a volume from 0 to 1. Tests pass their own. */
export type Chime = (volume: number) => void

let context: AudioContext | null = null

/**
 * A bright chime of three rising notes, about a second long, made by the page itself: no sound file.
 * Each note strikes and fades like a small bell. A browser without Web Audio stays quiet.
 */
export const chime: Chime = (volume) => {
  try {
    context ??= new AudioContext()
    const ctx = context
    void ctx.resume()
    const out = ctx.createGain()
    out.gain.value = Math.max(0, Math.min(1, volume)) * 0.4
    out.connect(ctx.destination)
    // C6, E6, G6: a major chord, one note after the other.
    ;[1046.5, 1318.5, 1568].forEach((hz, i) => {
      const at = ctx.currentTime + i * 0.12
      const tone = ctx.createOscillator()
      const fade = ctx.createGain()
      tone.type = "sine"
      tone.frequency.value = hz
      fade.gain.setValueAtTime(0.0001, at)
      fade.gain.exponentialRampToValueAtTime(1, at + 0.01)
      fade.gain.exponentialRampToValueAtTime(0.0001, at + 0.8)
      tone.connect(fade).connect(out)
      tone.start(at)
      tone.stop(at + 0.85)
    })
  } catch {
    // No sound here: the glow and the words still come.
  }
}
