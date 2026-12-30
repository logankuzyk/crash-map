import { Button } from '@ui-sdk/react/button'
import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { createToaster, Toast, ToastClose, ToastRegion, ToastTitle } from '@ui-sdk/react/toast'
import allWords from '@words'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { Leaving } from '../leaving'
import { getTheme, subscribeTheme, toggleTheme } from '../theme'
import type { Words } from '../words-shape'
import type { CrashMap } from './crash-map'
import { findPosition } from './position'
import { START } from './tilt'

const { location } = allWords
/** How long a message stays unless closed, in milliseconds. */
const messages = createToaster({ duration: 10_000 })

export function MapControls({ crashMap, words }: { crashMap: CrashMap; words: Words['map'] }) {
  const { map, view } = crashMap
  const [flat, setFlat] = useState(view.isFlat)
  const close = useSyncExternalStore(view.subscribe, () => map.getZoom() > START)
  const bearing = useSyncExternalStore(view.subscribe, () => map.getBearing())
  return (
    <>
      <div className="map-controls">
        <UseMyLocation crashMap={crashMap} />
        <ThemeButton words={words} />
        {close && (
          <Leaving to={() => map.getCanvas()}>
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
          <Leaving to={() => map.getCanvas()}>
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
      {/* Outside the controls, whose look it mustn't take. */}
      <ToastRegion aria-label={location.messages} side="top" toaster={messages}>
        {() => (
          <Toast className="location-message">
            <ToastTitle />
            <ToastClose aria-label={location.close}>
              <span aria-hidden="true">×</span>
            </ToastClose>
          </Toast>
        )}
      </ToastRegion>
    </>
  )
}

function ThemeButton({ words }: { words: Words['map'] }) {
  const light = useSyncExternalStore(subscribeTheme, getTheme) === 'light'
  return (
    <div className="theme-control">
      <Button aria-label={light ? words.use_dark : words.use_light} onClick={toggleTheme}>
        <svg
          aria-hidden="true"
          fill="none"
          height="22"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.7"
          viewBox="0 0 24 24"
          width="22"
        >
          {light ? (
            <path d="M20.5 15A8.5 8.5 0 0 1 9 3.5 8.7 8.7 0 1 0 20.5 15Z" />
          ) : (
            <>
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
            </>
          )}
        </svg>
      </Button>
    </div>
  )
}

function UseMyLocation({ crashMap }: { crashMap: CrashMap }) {
  // The map may be gone by the time the browser answers.
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => void (shown.current = false)
  }, [])

  async function find() {
    messages.dismiss()
    const found = await findPosition(navigator.geolocation)
    if (!shown.current) return
    if (found === 'failed') messages(location.failed)
    else if (found === 'outside') messages(location.outside_bc)
    else crashMap.showPosition(found, location.here)
  }

  return (
    <div>
      <Button aria-label={location.use} onClick={find} pendingAnnouncement={location.waiting}>
        <svg aria-hidden="true" height="24" viewBox="-12 -12 24 24" width="24">
          <g fill="none" stroke="currentColor" strokeWidth="2">
            <circle r="6.5" />
            <path d="M0-11v4.5M0 11V6.5M-11 0h4.5M11 0H6.5" />
          </g>
          <circle fill="currentColor" r="2.5" />
        </svg>
      </Button>
    </div>
  )
}
