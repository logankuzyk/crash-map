// The map itself, kept out of React: React makes one, holds it and removes it. The crashes, the
// panel and the controls on the map plug in through `map`.
import 'maplibre-gl/dist/maplibre-gl.css'
import { addProtocol, Map as MapLibre, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

import { backgroundStyle, SOURCE } from './style'
import { PROTOCOL, tileProtocol } from './tiles'

/** West, south, east and north. */
export type Bounds = [number, number, number, number]

/** The whole of Vancouver, which the map opens on. */
export const VANCOUVER: Bounds = [-123.235, 49.195, -123.015, 49.32]

/** What can stop the map from drawing. */
export type MapProblem = 'background-map' | 'no-webgl'

export interface MapOptions {
  /** The background map file's address. */
  backgroundMap: string
  /** Without it, a problem is only logged. */
  onProblem?: (problem: MapProblem) => void
  /** What screen readers call the map. */
  title: string
}

/** While the map moves, how long a tile must still be wanted before it is read. This about halves
 * the requests in a visit, for a little more blank map in the middle of a flight. */
const WAIT_WHILE_MOVING = 200

let protocolAdded = false
/** The map on the page. There is only ever one. */
let shown: MapLibre | undefined

/** Opens the map in `container`, or reports why it can't. */
export function openMap(container: HTMLElement, options: MapOptions): CrashMap | undefined {
  try {
    return new CrashMap(container, options)
  } catch (error) {
    // MapLibre can't start without WebGL.
    report(options, 'no-webgl', error)
  }
}

export class CrashMap {
  readonly map: MapLibre

  constructor(container: HTMLElement, options: MapOptions) {
    if (!protocolAdded) {
      setWorkerUrl(workerUrl)
      addProtocol(
        PROTOCOL,
        tileProtocol({ wait: () => (shown?.isMoving() ? WAIT_WHILE_MOVING : 0) }),
      )
      protocolAdded = true
    }
    const tiles = `${PROTOCOL}://${new URL(options.backgroundMap, location.href).href}`
    this.map = new MapLibre({
      attributionControl: false,
      bearing: 0,
      bounds: VANCOUVER,
      container,
      fitBoundsOptions: { padding: 10 },
      locale: { 'Map.Title': options.title },
      maxBounds: [-175, 25, -75, 74],
      maxPitch: 65,
      maxZoom: 18.5,
      minZoom: 3,
      pitch: 0,
      pixelRatio: Math.min(devicePixelRatio, 2),
      style: backgroundStyle(tiles),
    })
    shown = this.map
    this.map.on('error', (event) => {
      if ('sourceId' in event && event.sourceId === SOURCE) {
        report(options, 'background-map', event.error)
      } else {
        console.error(event.error)
      }
    })
  }

  remove(): void {
    if (shown === this.map) shown = undefined
    this.map.remove()
  }
}

function report({ onProblem }: MapOptions, problem: MapProblem, error: unknown) {
  if (onProblem) onProblem(problem)
  else console.error(error)
}
