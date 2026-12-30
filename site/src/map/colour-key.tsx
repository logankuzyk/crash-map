import { fill, type Words } from '../words-shape'
import { FROST } from './colours'
import { countAt } from './frost'
import type { CoveredEdges } from './in-view'

const number = new Intl.NumberFormat('en-CA')

export function ColourKey({
  bottom,
  covered,
  top,
  words,
}: {
  bottom?: string
  covered?: CoveredEdges
  top: number
  words: Words['map']['key']
}) {
  return (
    <figure
      className="colour-key"
      style={{ bottom: bottom ?? (covered?.bottom ?? 0) + 10, left: (covered?.left ?? 0) + 10 }}
    >
      <figcaption>{words.title}</figcaption>
      <div
        aria-hidden="true"
        className="colour-ramp"
        style={{ background: `linear-gradient(in srgb to right, ${FROST.join(', ')})` }}
      />
      <div className="colour-ticks">
        <span>{fill(words.number, { count: number.format(countAt(0, top)) })}</span>
        <span>{fill(words.number, { count: number.format(countAt(0.5, top)) })}</span>
        <span>{fill(words.highest, { count: number.format(top) })}</span>
      </div>
    </figure>
  )
}
