import { useSyncExternalStore } from 'react'

import { getTheme, subscribeTheme } from '../theme'
import { fill, type Words } from '../words-shape'
import type { CrashMap } from './crash-map'
import { countAt, keyRamp } from './frost'
import type { CoveredEdges } from './in-view'

const number = new Intl.NumberFormat('en-CA')

export function ColourKey({
  bottom,
  covered,
  crashMap,
  top,
  words,
}: {
  bottom?: string
  covered?: CoveredEdges
  crashMap: CrashMap
  top: number
  words: Words['map']['key']
}) {
  const theme = useSyncExternalStore(subscribeTheme, getTheme)
  const zoom = useSyncExternalStore(crashMap.view.subscribe, () =>
    theme === 'light' ? crashMap.map.getZoom() : 0,
  )
  const ramp = keyRamp(theme, top, zoom)
  return (
    <figure
      className="colour-key"
      style={{ bottom: bottom ?? (covered?.bottom ?? 0) + 10, left: (covered?.left ?? 0) + 10 }}
    >
      <figcaption>{words.title}</figcaption>
      <div
        aria-hidden="true"
        className="colour-ramp"
        style={{ background: `linear-gradient(in srgb to right, ${ramp.join(', ')})` }}
      />
      <div className="colour-ticks">
        <span>{fill(words.number, { count: number.format(countAt(0, top)) })}</span>
        <span>{fill(words.number, { count: number.format(countAt(0.5, top)) })}</span>
        <span>{fill(words.highest, { count: number.format(top) })}</span>
      </div>
    </figure>
  )
}
