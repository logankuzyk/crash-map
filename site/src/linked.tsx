import type { ReactNode } from 'react'

import { LINK } from './words-shape.ts'

/** The text with each `[words](address)` as a link. */
export function linked(text: string): ReactNode[] {
  // Splitting on the link's two groups gives text, words, address, text, and so on.
  const parts = text.split(LINK)
  return parts.map((part, i) => {
    if (i % 3 === 0) return part
    if (i % 3 === 2) return null
    return (
      <a href={parts[i + 1]} key={i}>
        {part}
      </a>
    )
  })
}
