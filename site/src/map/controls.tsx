import { Button } from '@ui-sdk/react/button'
import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { type ReactNode, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

import type { Words } from '../words-shape'
import type { CrashMap } from './crash-map'
import { START } from './tilt'

export function MapControls({ crashMap, words }: { crashMap: CrashMap; words: Words['map'] }) {
  const { map, view } = crashMap
  const [flat, setFlat] = useState(view.isFlat)
  const close = useSyncExternalStore(view.subscribe, () => map.getZoom() > START)
  const bearing = useSyncExternalStore(view.subscribe, () => map.getBearing())
  return (
    <div className="map-controls">
      {close && (
        <Leaving to={map.getCanvas()}>
          <SegmentedControl
            aria-label={words.view}
            onValueChange={(value) => {
              if (!value) return
              setFlat(value === 'flat')
              view.flatten(value === 'flat')
            }}
            value={flat ? 'flat' : 'columns'}
          >
            <SegmentedControlItem value="flat">{words.flat}</SegmentedControlItem>
            <SegmentedControlItem value="columns">{words.columns}</SegmentedControlItem>
          </SegmentedControl>
        </Leaving>
      )}
      {Math.abs(bearing) > 0.01 && (
        <Leaving to={map.getCanvas()}>
          <Button aria-label={words.north} onClick={view.north}>
            <svg
              aria-hidden="true"
              height="28"
              style={{ transform: `rotate(${-bearing}deg)` }}
              viewBox="-14 -14 28 28"
              width="28"
            >
              <path d="M0 -13 5 0H-5Z" fill="var(--aurora-red)" />
              <path d="M0 13 5 0H-5Z" fill="currentColor" />
            </svg>
          </Button>
        </Leaving>
      )}
    </div>
  )
}

/** Hands keyboard focus to `to` when a control goes away with it, instead of losing it. */
function Leaving({ children, to }: { children: ReactNode; to: HTMLElement }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = box.current!
    return () => {
      if (element.contains(document.activeElement)) to.focus()
    }
  }, [to])
  return <div ref={box}>{children}</div>
}
