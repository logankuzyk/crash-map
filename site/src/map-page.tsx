import crashUrl from '@data/crashes.bin.gz?url'
import { years } from '@data/edition.json'
import { useEffect, useRef, useState } from 'react'

import { createCounter } from './count'
import { loadCrashes } from './crashes'
import { DEFAULT_FILTERS, type FilterState } from './filters'
import { linked } from './linked.tsx'
import { MapControls } from './map/controls'
import { type CrashMap, openMap, type SavedView } from './map/crash-map.ts'
import type { Words } from './words-shape.ts'

/** The map page's app, drawn over the words already in its HTML. */
export function MapPage({ words }: { words: Words['map'] }) {
  return (
    <>
      <MapView backgroundMap={import.meta.env.BACKGROUND_MAP_URL} words={words} />
      <p className="attribution">{linked(words.attribution)}</p>
    </>
  )
}

function MapView({ backgroundMap, words }: { backgroundMap: string; words: Words['map'] }) {
  const { title } = words
  const [active, setActive] = useState<CrashMap>()
  const container = useRef<HTMLDivElement>(null)
  const picked = useRef<number | undefined>(undefined)
  // Set when the map has to be opened again.
  const [view, setView] = useState<SavedView>()
  useEffect(() => {
    const crashMap = openMap(container.current!, {
      backgroundMap,
      onLost: setView,
      onPick: (index) => {
        picked.current = index
      },
      title,
      view,
    })
    if (!crashMap) return
    let removed = false
    void Promise.all([loadCrashes(crashUrl), import('./map/overlay')])
      .then(([crashes, { addLights }]) => {
        if (removed) return
        const count = createCounter(crashes, years)
        setActive(crashMap)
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
      setActive(undefined)
      crashMap.remove()
    }
  }, [backgroundMap, title, view])
  return (
    <>
      <div className="map" ref={container} />
      {active && <MapControls crashMap={active} words={words} />}
    </>
  )
}
