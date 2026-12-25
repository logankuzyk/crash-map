// The map itself, kept out of React: React makes one, holds it and removes it. The crashes, the
// panel and the controls on the map plug in through `map`.
import 'maplibre-gl/dist/maplibre-gl.css'
import { addProtocol, Map as MapLibre, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

import type { Crashes } from '../crashes'
import type { addLights } from './overlay'
import { backgroundStyle, SOURCE } from './style'
import { PROTOCOL, tileProtocol } from './tiles'
import { followZoom } from './tilt'

/** West, south, east and north. */
export type Bounds = [number, number, number, number]

/** The whole of Vancouver, which the map opens on. */
export const VANCOUVER: Bounds = [-123.235, 49.195, -123.015, 49.32]

/** What can stop the map from drawing. */
export type MapProblem = 'background-map' | 'no-webgl'

/** What it takes to open the map where it was. */
export interface SavedView {
  bearing: number
  center: [number, number]
  flat: boolean
  picked: number | undefined
  pitch: number
  zoom: number
}

export interface MapOptions {
  /** The background map file's address. */
  backgroundMap: string
  /** The browser took back the graphics memory and gave it out again. MapLibre redraws its own
   * layers but deck.gl can't, so open a new map with this view. */
  onLost?: (view: SavedView) => void
  /** Index in the crash file, or undefined when the selection clears. */
  onPick?: (location: number | undefined) => void
  /** Without it, a problem is only logged. */
  onProblem?: (problem: MapProblem) => void
  /** What screen readers call the map. */
  title: string
  /** Where to open. Without it the map opens on Vancouver. */
  view?: SavedView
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
  readonly view: ReturnType<typeof followZoom>

  private frame = 0
  private lights?: ReturnType<typeof addLights>
  private readonly opening = new AbortController()

  constructor(
    container: HTMLElement,
    private readonly options: MapOptions,
  ) {
    if (!protocolAdded) {
      setWorkerUrl(workerUrl)
      addProtocol(
        PROTOCOL,
        tileProtocol({ wait: () => (shown?.isMoving() ? WAIT_WHILE_MOVING : 0) }),
      )
      protocolAdded = true
    }
    const tiles = `${PROTOCOL}://${new URL(options.backgroundMap, location.href).href}`
    const { view } = options
    this.map = new MapLibre({
      attributionControl: false,
      ...(view
        ? { bearing: view.bearing, center: view.center, pitch: view.pitch, zoom: view.zoom }
        : { bounds: VANCOUVER, fitBoundsOptions: { padding: 10 } }),
      container,
      locale: { 'Map.Title': options.title },
      maxBounds: [-175, 25, -75, 74],
      maxPitch: 65,
      maxZoom: 18.5,
      minZoom: 3,
      pixelRatio: Math.min(devicePixelRatio, 2),
      style: backgroundStyle(tiles),
    })
    this.view = followZoom(this.map, view)
    if (view) this.opening.abort()
    this.map.on('webglcontextrestored', () => options.onLost?.(this.save()))
    shown = this.map
    for (const type of ['pointerdown', 'wheel', 'keydown']) {
      container.addEventListener(type, this.skip, {
        capture: true,
        passive: true,
        signal: this.opening.signal,
      })
    }
    this.map.on('error', (event) => {
      if ('sourceId' in event && event.sourceId === SOURCE) {
        report(options, 'background-map', event.error)
      } else {
        console.error(event.error)
      }
    })
  }

  remove(): void {
    this.opening.abort()
    cancelAnimationFrame(this.frame)
    if (shown === this.map) shown = undefined
    this.map.remove()
  }

  save(): SavedView {
    const { map } = this
    const { lat, lng } = map.getCenter()
    return {
      bearing: map.getBearing(),
      center: [lng, lat],
      flat: this.view.isFlat(),
      picked: this.lights?.selected(),
      pitch: map.getPitch(),
      zoom: map.getZoom(),
    }
  }

  /** A recount may reuse the same array. Pass a top to override the province-wide scale. */
  setCounts(counts: Uint32Array, top?: number) {
    this.lights?.update(counts, top)
  }

  /** Attach the overlay once the crash file and deck.gl have both arrived. */
  showCrashes(add: typeof addLights, crashes: Crashes, counts: Uint32Array) {
    this.lights = add(
      this.map,
      crashes,
      this.view.rise,
      this.options.onPick,
      this.options.view?.picked,
    )
    const play =
      !this.opening.signal.aborted && !matchMedia('(prefers-reduced-motion: reduce)').matches
    this.lights.update(counts)
    if (!play) return this.opening.abort()
    const start = performance.now()
    const tick = () => {
      const t = (performance.now() - start) / 2600
      if (t >= 1) return this.skip()
      this.lights?.showWithin(0.2 + 45 * t ** 2.2)
      this.frame = requestAnimationFrame(tick)
    }
    tick()
  }

  private skip = () => {
    this.opening.abort()
    cancelAnimationFrame(this.frame)
    this.lights?.showWithin()
  }
}

function report({ onProblem }: MapOptions, problem: MapProblem, error: unknown) {
  if (onProblem) onProblem(problem)
  else console.error(error)
}
