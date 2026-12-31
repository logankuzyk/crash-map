import './styles/ranked-list.css'

import { Button } from '@ui-sdk/react/button'
import words from '@words'
import { useId } from 'react'

import { Leaving } from './leaving'
import { Notice } from './notice'
import type { Ranking } from './rank'
import type { PlaceName } from './use-search'
import { fill } from './words-shape'

const { ranked } = words.map
const number = new Intl.NumberFormat('en-CA')

export interface RankedListProps {
  failed: boolean
  moving: boolean
  names: ReadonlyMap<number, PlaceName>
  onChoose: (location: number) => void
  ranking: Ranking
  retry: () => void
  to: () => HTMLElement | null
}

function rowLabel(name: PlaceName, count: number) {
  return count === 1
    ? fill(ranked.row_one, { ...name })
    : fill(ranked.row, { ...name, count: number.format(count) })
}

function tiedNote(tied: number, crashes: number) {
  if (crashes === 1)
    return tied === 1
      ? ranked.tied_one_single
      : fill(ranked.tied_single, { count: number.format(tied) })
  return fill(tied === 1 ? ranked.tied_one : ranked.tied, {
    count: number.format(tied),
    crashes: number.format(crashes),
  })
}

export function RankedList({
  failed,
  moving,
  names,
  onChoose,
  ranking: { places, tied },
  retry,
  to,
}: RankedListProps) {
  const title = useId()
  if (!places.length) return null
  const most = places[0]!.count
  return (
    <section aria-labelledby={title} className="ranked" data-moving={moving || undefined}>
      <h2 id={title}>{ranked.title}</h2>
      {failed ? (
        <Notice retry={retry} to={to}>
          {words.errors.place_names}
        </Notice>
      ) : (
        <>
          {/* Safari needs the role when CSS removes list markers. */}
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
          <ol role="list">
            {places.map(({ count, location, rank }, index) => {
              const name = names.get(location)
              const crashes = number.format(count)
              return (
                // A focused row stays at the same position as Locations move in or out.
                <li key={index + 1}>
                  <span aria-hidden="true" className="ranked-place">
                    {rank}
                  </span>
                  <Leaving to={to}>
                    <Button
                      aria-label={name ? rowLabel(name, count) : ranked.loading}
                      onClick={() => onChoose(location)}
                    >
                      <span className="ranked-name">
                        {name ? (
                          <>
                            <span>{name.name}</span> <small>{name.municipality}</small>
                          </>
                        ) : (
                          <span className="ranked-waiting" />
                        )}
                      </span>{' '}
                      <span aria-hidden="true" className="ranked-count">
                        {crashes}
                      </span>
                      <span className="ranked-bar" style={{ width: `${(count / most) * 100}%` }} />
                    </Button>
                  </Leaving>
                </li>
              )
            })}
          </ol>
          {tied > 0 && <p className="ranked-note">{tiedNote(tied, places.at(-1)!.count)}</p>}
        </>
      )}
    </section>
  )
}
