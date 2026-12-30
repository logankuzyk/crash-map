import type { Theme } from '../theme'
import { BACKGROUND, CRASH_COLOURS, INK_FLOOR } from './colours'

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const stops = {
  dark: CRASH_COLOURS.dark.ramp.map(rgb),
  light: CRASH_COLOURS.light.ramp.map(rgb),
}
const land = rgb(BACKGROUND.light.land)
const POWER = 0.42
/** deck.gl raises a layer's opacity to 1 / GAMMA. */
const GAMMA = 2.2
/** How strong light mode's ink is once zoomed in. */
const INK = 0.93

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
  if (theme === 'light') {
    // Faint when zoomed out, where crashes overlap, so a city's busy parts still show.
    const near = Math.min(1, Math.max(0, (z - 4) / 6.5)) ** 2
    return (0.08 + (INK - 0.08) * near) ** GAMMA
  }
  if (z < 8) return 0.5 - (0.14 * Math.max(0, z - 4)) / 4
  if (z < 10.5) return 0.36 + (0.14 * (z - 8)) / 2.5
  return Math.min(1, 0.5 + (z - 10.5) / 7)
}

/** A light's colour on land once zoomed in, for the colour key and the columns. */
function inkOnLand(t: number) {
  const a = (alpha(t, 'light') / 255) * INK
  return channels(t, 'light').map((c, i) => {
    const floor = INK_FLOOR[i]!
    return Math.round(floor + (land[i]! - floor) * (1 - a * (1 - c / 255)))
  })
}

export function columnColour(count: number, top: number, theme: Theme) {
  const t = Math.min(1, (count / top) ** POWER)
  return (theme === 'light' ? inkOnLand(t) : channels(t, theme)) as [number, number, number]
}

export function keyRamp(theme: Theme, top: number) {
  if (theme === 'dark') return CRASH_COLOURS.dark.ramp
  const first = (1 / top) ** POWER
  return [0, 0.25, 0.5, 0.75, 1].map((t) => `rgb(${inkOnLand(Math.max(first, t)).join(' ')})`)
}
