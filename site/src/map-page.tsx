import { useEffect, useRef } from 'react'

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
  useEffect(() => {
    const crashMap = openMap(container.current!, { backgroundMap, title })
    return () => crashMap?.remove()
  }, [backgroundMap, title])
  return <div className="map" ref={container} />
}
