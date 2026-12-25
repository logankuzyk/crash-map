export const FROST = ['#2c4263', '#4a6d9c', '#6fa3c0', '#a5d8e3', '#f4fbfd']
const stops = FROST.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)))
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

export function colour(count: number, top: number) {
  const t = Math.min(1, (count / top) ** POWER)
  const position = t * (stops.length - 1)
  const left = Math.min(stops.length - 2, Math.floor(position))
  const rgb = stops[left]!.map((a, i) =>
    Math.floor(a + (stops[left + 1]![i]! - a) * (position - left)),
  )
  return [...rgb, count ? Math.round(90 + 165 * t) : 0]
}
