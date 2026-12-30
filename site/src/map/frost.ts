import type { Theme } from '../theme'
import { BACKGROUND, CRASH_COLOURS, INK_FLOOR } from './colours'

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const stops = {
  dark: CRASH_COLOURS.dark.ramp.map(rgb),
  light: CRASH_COLOURS.light.ramp.map(rgb),
}
const POWER = 0.42

/** Round the 99.9th percentile up to one significant digit. */
export function scaleTop(counts: Uint32Array) {
  const lit = counts.filter((n) => n > 0).sort()
  const peak = lit[Math.floor(lit.length * 0.999)] ?? 1
  const unit = 10 ** Math.floor(Math.log10(peak))
  return Math.max(20, Math.ceil(peak / unit) * unit)
}

/** Fade the scale at a constant ratio, slowing at each end. Use the key's whole numbers. */
export function fadeTop(from: number, to: number, t: number) {
  const eased = t * t * (3 - 2 * t)
  return Math.round(from * (to / from) ** eased)
}

/** The count at a fraction of the way along the colour key. */
export function countAt(fraction: number, top: number) {
  return Math.max(1, Math.round(top * fraction ** (1 / POWER)))
}

export function colour(count: number, top: number, theme: Theme = 'dark') {
  const t = Math.min(1, (count / top) ** POWER)
  return [...channels(t, theme), count ? alpha(t, theme) : 0]
}

function channels(t: number, theme: Theme) {
  const palette = stops[theme]
  const position = t * (palette.length - 1)
  const left = Math.min(palette.length - 2, Math.floor(position))
  return palette[left]!.map((a, i) =>
    Math.floor(a + (palette[left + 1]![i]! - a) * (position - left)),
  )
}

function alpha(t: number, theme: Theme) {
  return Math.round(theme === 'light' ? 215 + 40 * t : 90 + 165 * t)
}

export function lightOpacity(z: number, theme: Theme) {
  if (theme === 'light') return 0.8 + 0.08 * Math.min(1, Math.max(0, (z - 10) / 6))
  if (z < 8) return 0.5 - (0.14 * Math.max(0, z - 4)) / 4
  if (z < 10.5) return 0.36 + (0.14 * (z - 8)) / 2.5
  return Math.min(1, 0.5 + (z - 10.5) / 7)
}

export function keyRamp(theme: Theme, top: number, zoom: number) {
  if (theme === 'dark') return CRASH_COLOURS.dark.ramp
  const land = rgb(BACKGROUND.light.land)
  const opacity = lightOpacity(zoom, theme) ** (1 / 2.2)
  const first = (1 / top) ** POWER
  // Match the centre of a fully revealed light on land. Deck.gl gamma-corrects layer opacity.
  return [0, 0.25, 0.5, 0.75, 1].map((fraction) => {
    const t = Math.max(first, fraction)
    const a = (alpha(t, theme) / 255) * opacity
    const mixed = channels(t, theme).map((c, i) => {
      const floor = INK_FLOOR[i]!
      return Math.round(floor + (land[i]! - floor) * (1 - a * (1 - c / 255)))
    })
    return `rgb(${mixed.join(' ')})`
  })
}
