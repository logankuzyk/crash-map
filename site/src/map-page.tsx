import crashUrl from '@data/crashes.bin.gz?url'
import { years } from '@data/edition.json'
import { useEffect, useRef } from 'react'

import { createCounter } from './count'
import { loadCrashes } from './crashes'
import { DEFAULT_FILTERS, type FilterState } from './filters'
import { linked } from './linked.tsx'
import { openMap } from './map/crash-map.ts'
import type { Words } from './words-shape.ts'

/** The map page's app, drawn over the words already in its HTML. */
export function MapPage({ words }: { words: Words['map'] }) {
  return (
    <>
      <MapView backgroundMap={import.meta.env.BACKGROUND_MAP_URL} title={words.title} />
      <p className="attribution">{linked(words.attribution)}</p>
    </>
  )
}

function MapView({ backgroundMap, title }: { backgroundMap: string; title: string }) {
  const container = useRef<HTMLDivElement>(null)
  const picked = useRef<number | undefined>(undefined)
  useEffect(() => {
    const crashMap = openMap(container.current!, {
      backgroundMap,
      onPick: (index) => {
        picked.current = index
      },
      title,
    })
    if (!crashMap) return
    let removed = false
    void Promise.all([loadCrashes(crashUrl), import('./map/overlay')])
      .then(([crashes, { addLights }]) => {
        if (removed) return
        const count = createCounter(crashes, years)
        crashMap.showCrashes(addLights, crashes, count(DEFAULT_FILTERS).perLocation)
        if (import.meta.env.DEV)
          Object.assign(window, {
            crashMap,
            filter: (filters: Partial<FilterState>) =>
              crashMap.setCounts(count({ ...DEFAULT_FILTERS, ...filters }).perLocation),
          })
      })
      .catch((error) => console.error(error))
    return () => {
      removed = true
      crashMap.remove()
    }
  }, [backgroundMap, title])
  return <div className="map" ref={container} />
}
