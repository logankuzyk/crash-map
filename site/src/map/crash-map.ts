// The map itself, kept out of React: React makes one, holds it and removes it. The crashes, the
// panel and the controls on the map plug in through `map`.
import 'maplibre-gl/dist/maplibre-gl.css'
import { addProtocol, Map as MapLibre, Marker, MercatorCoordinate, setWorkerUrl } from 'maplibre-gl'
import workerSource from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw'

import type { Crashes } from '../crashes'
import { MAX_TILT, type View, ZOOM } from '../links'
import type { SearchTarget } from '../search'
import { getTheme, subscribeTheme } from '../theme'
import type { Bounds } from './bounds'
import { fadeTop, scaleTop } from './frost'
import { type CoveredEdges, groundInView, type InView, locateInView } from './in-view'
import { locations, spreadReach } from './lights'
import { ABOVE_SHEET, limitedBearing, limits, shifted } from './limits'
import type { addLights } from './overlay'
import { followPosition, type Position } from './position'
import { backgroundStyle, paintBackground, SOURCE } from './style'
import { PROTOCOL, tileProtocol } from './tiles'
import { followZoom, START } from './tilt'

/** The whole of Vancouver, which the map opens on. */
export const VANCOUVER: Bounds = [-123.235, 49.195, -123.015, 49.32]

/** What can stop the map from drawing. `lights` is the lights' code failing to load or start. */
export type MapProblem = 'background-map' | 'lights' | 'no-webgl'

/** The zoom search and “Use my location” fly to. */
const STREET = 15.5

/** What it takes to open the map where it was. */
export interface SavedView {
  /** Nothing has moved the map from where it opens, so a link needn't hold its position. */
  atStart: boolean
  bearing: number
  center: [number, number]
  flat: boolean
  /** The tilt was set by hand. */
  hand: boolean
  /** Where the visitor is, once they have asked to see it, and what screen readers call it. */
  here?: { at: [number, number]; label: string; moved: boolean }
  picked: number | undefined
  pitch: number
  zoom: number
}

export interface MapOptions {
  /** The background map file's address. */
  backgroundMap: string
  /** What the menu covers as the map opens. */
  covered?: CoveredEdges
  /** What the address asked for. The map opens with its position in the middle of what the menu
   * leaves, or else on its Location, and the lights spread from there. */
  link?: View
  onInView?: (view: InView) => void
  /** The browser took back the graphics memory and gave it out again. MapLibre redraws its own
   * layers but deck.gl can't, so open a new map with this view. */
  onLost?: (view: SavedView) => void
  /** Index in the crash file, or undefined when the selection clears. */
  onPick?: (location: number | undefined, source: 'map' | 'search') => void
  /** A problem is logged either way. Undefined once the background map draws again. */
  onProblem?: (problem: MapProblem | undefined) => void
  /** The current white point, including the frames of a fade. */
  onScale?: (top: number) => void
  /** What screen readers call the map. */
  title: string
  /** Where to open. Without it or a `link`, the map opens on Vancouver. */
  view?: SavedView
}

/** While the map moves, how long a tile must still be wanted before it is read. This about halves
 * the requests in a visit, for a little more blank map in the middle of a flight. */
const WAIT_WHILE_MOVING = 200

const COUNT_INTERVAL = 100
const SCALE_FADE = 450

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

  private covered: CoveredEdges
  private crashes?: {
    counts: Uint32Array
    found: Uint32Array
    points: ReturnType<typeof locations>
  }
  private frame = 0
  private here?: { at: [number, number]; marker: Marker }
  private readonly holding = new AbortController()
  private lights?: ReturnType<typeof addLights>
  /** The link's place for the map, held until the visitor first does something. */
  private linked?: { bearing: number; latitude: number; longitude: number; zoom: number }
  private lookedAt = -Infinity
  private readonly opening = new AbortController()
  /** Where the opening spreads from, if a link gave it. */
  private readonly origin?: { latitude: number; longitude: number }
  private panelShift = 0
  private readonly position: ReturnType<typeof followPosition>
  private scaleFrame = 0
  private settleTimer = 0
  private readonly startedAt?: string
  private top?: number

  constructor(
    container: HTMLElement,
    private readonly options: MapOptions,
  ) {
    if (!protocolAdded) {
      // Tiles wait for the worker. Ship it with the map so it never queues behind the crash file.
      // Keep one URL for the page, including any map opened again after a failure.
      setWorkerUrl(URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' })))
      addProtocol(
        PROTOCOL,
        tileProtocol({ wait: () => (shown?.isMoving() ? WAIT_WHILE_MOVING : 0) }),
      )
      protocolAdded = true
    }
    const tiles = `${PROTOCOL}://${new URL(options.backgroundMap, location.href).href}`
    const { view } = options
    const link = view ? undefined : options.link
    const at = link?.position ?? (link?.location ? { ...link.location, zoom: STREET } : undefined)
    this.origin = at
    this.covered = options.covered ?? {}
    const { constrain, minZoom } = limits(
      container.clientWidth,
      container.clientHeight,
      this.padding(),
      () => this.map?.getBearing() ?? view?.bearing ?? link?.turn ?? 0,
    )
    const theme = getTheme()
    this.map = new MapLibre({
      attributionControl: false,
      ...(view
        ? { bearing: view.bearing, center: view.center, pitch: view.pitch, zoom: view.zoom }
        : at
          ? { bearing: link?.turn, center: [at.longitude, at.latitude], zoom: at.zoom }
          : { bounds: VANCOUVER, fitBoundsOptions: { padding: around(options.covered) } }),
      container,
      locale: { 'Map.Title': options.title },
      maxPitch: MAX_TILT,
      maxZoom: ZOOM.max,
      minZoom,
      pixelRatio: Math.min(devicePixelRatio, 2),
      style: backgroundStyle(tiles, theme),
      transformConstrain: constrain,
    })
    this.view = followZoom(
      this.map,
      view
        ? { flat: view.flat, hand: view.hand ? view : undefined }
        : link && {
            flat: !!link.flat,
            hand: at && link.tilt !== undefined ? { pitch: link.tilt, zoom: at.zoom } : undefined,
          },
    )
    this.map.once('style.load', () => {
      if (getTheme() !== theme) paintBackground(this.map, getTheme())
    })
    const unsubscribeTheme = subscribeTheme(() => {
      // The map opens again with the new theme once its graphics memory is back.
      if (this.map.getCanvas().getContext('webgl2')?.isContextLost()) return
      const next = getTheme()
      if (this.map.getLayer('sea')) paintBackground(this.map, next)
      this.lights?.setTheme(next)
    })
    this.map.once('remove', unsubscribeTheme)
    this.map.on('resize', () => this.resizeLimits())
    this.position = followPosition(
      {
        getCenter: () => this.map.getCenter(),
        getMiddle: () => this.middle(),
        getZoom: () => this.map.getZoom(),
        on: (type, listener) => this.map.on(type, listener),
      },
      view?.here && {
        moved: view.here.moved,
        visitor: { latitude: view.here.at[1], longitude: view.here.at[0] },
      },
    )
    if (view?.here) this.mark(view.here.at, view.here.label)
    if (view) this.opening.abort()
    if (at) this.hold({ ...at, bearing: link!.turn ?? 0 })
    if (view ? view.atStart : !at) this.startedAt = this.camera()
    this.map.on('webglcontextrestored', () => options.onLost?.(this.save()))
    shown = this.map
    for (const type of ['pointerdown', 'wheel', 'keydown']) {
      container.addEventListener(type, this.skip, {
        capture: true,
        passive: true,
        signal: this.opening.signal,
      })
    }
    this.map.on('move', this.moving)
    this.map.on('moveend', this.settle)
    this.map.on('sourcedata', (event) => {
      if (event.sourceId === SOURCE && event.tile) options.onProblem?.(undefined)
    })
    this.map.on('error', (event) => {
      // MapLibre's worker draws the background map, and says this when it can't load.
      const worker = event.error?.message?.startsWith('Worker failed to load')
      if (worker || ('sourceId' in event && event.sourceId === SOURCE)) {
        report(options, 'background-map', event.error)
      } else {
        console.error(event.error)
      }
    })
  }

  /** The map's part of a link. Its position is left out while nothing has moved the map and no
   * Location is `open`, and after “Use my location” while the map is near the visitor. */
  linkView(open: boolean): Pick<View, 'flat' | 'position' | 'tilt' | 'turn'> {
    const atStart = !open && this.camera() === this.startedAt
    return {
      flat: this.view.isFlat(),
      position: atStart ? undefined : this.position.link(),
      tilt: this.view.handPitch(),
      turn: this.map.getBearing(),
    }
  }

  /** The point in the middle of the part of the map the menu doesn't cover. */
  middle() {
    const { clientHeight, clientWidth } = this.map.getContainer()
    const { bottom = 0, left = 0 } = this.covered
    return this.map.unproject([(clientWidth + left) / 2, (clientHeight - bottom) / 2])
  }

  /** Marks a Location, or clears the mark, without moving the map. */
  pick(location?: number) {
    this.lights?.pick(location, 'search')
  }

  remove(): void {
    this.holding.abort()
    this.opening.abort()
    cancelAnimationFrame(this.frame)
    cancelAnimationFrame(this.scaleFrame)
    clearTimeout(this.settleTimer)
    if (shown === this.map) shown = undefined
    this.map.remove()
  }

  /** Moves a tapped Location out from under the half-open sheet its details bring up. */
  reveal(location: number) {
    const sheet = this.sheet()
    if (!sheet || !this.crashes) return
    const { positions } = this.crashes.points
    const point: [number, number] = [positions[location * 2]!, positions[location * 2 + 1]!]
    const { x, y } = this.map.project(point)
    const { clientHeight, clientWidth } = this.map.getContainer()
    if (y < clientHeight - sheet - 40) return
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 500
    const { revealCamera } = limits(clientWidth, clientHeight, this.padding(), () =>
      this.map.getBearing(),
    )
    const camera = revealCamera(MercatorCoordinate.fromLngLat(point), x, this.map.getZoom())
    if (camera) this.map.easeTo({ ...camera, duration }, { search: true })
    else
      this.map.panBy([0, y - (clientHeight - sheet) * ABOVE_SHEET], { duration }, { search: true })
  }

  save(): SavedView {
    const { map } = this
    const { lat, lng } = map.getCenter()
    return {
      atStart: this.camera() === this.startedAt,
      bearing: this.view.isFlat() ? 0 : map.getBearing(),
      center: [lng, lat],
      flat: this.view.isFlat(),
      hand: this.view.handPitch() !== undefined,
      here: this.here && {
        at: this.here.at,
        label: this.here.marker.getElement().getAttribute('aria-label')!,
        moved: this.position.moved(),
      },
      picked: this.lights?.selected(),
      pitch: this.view.pitch(),
      zoom: map.getZoom(),
    }
  }

  searchBounds(): Bounds {
    const { clientHeight, clientWidth } = this.map.getContainer()
    const { bottom = 0, left = 0 } = this.covered
    const corners = [left, clientWidth].flatMap((x) =>
      [0, clientHeight - bottom].map((y) => this.map.unproject([x, y])),
    )
    const lng = corners.map((p) => p.lng)
    const lat = corners.map((p) => p.lat)
    return [Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)]
  }

  /** A recount may reuse the same array. */
  setCounts(counts: Uint32Array) {
    if (!this.crashes) return
    this.crashes.counts = counts
    cancelAnimationFrame(this.scaleFrame)
    const view = this.updateInView()
    this.top = scaleTop(Uint32Array.from(view.locations, (i) => counts[i]!))
    this.lights?.setCounts(counts, this.top)
    this.options.onScale?.(this.top)
    return view
  }

  /**
   * Pass the folded sheet's edges on a phone, even while the sheet is open. Folding the panel
   * leaves the map where it is; a new window size keeps the same ground in the middle.
   */
  setCovered(covered: CoveredEdges = {}) {
    const { folded, left: previous } = this.covered
    const folding = folded !== covered.folded
    this.covered = covered
    const fitting = this.resizeLimits()
    // What the menu covers is only known for sure once it has its words and counts.
    if (!fitting && this.linked) this.place()
    else if (!fitting && !folding && previous && covered.left && previous !== covered.left) {
      // Don't interrupt a flight from search.
      this.panelShift += (previous - covered.left) / 2
      if (this.map.isMoving()) this.map.once('moveend', this.shiftMap)
      else this.shiftMap()
    } else if (!covered.left) this.panelShift = 0
    if (this.crashes) {
      this.updateInView()
      this.settle()
    }
  }

  /** Attach the overlay once the crash file and deck.gl have both arrived. */
  showCrashes(add: typeof addLights, crashes: Crashes, counts: Uint32Array) {
    const points = locations(crashes, this.origin)
    this.crashes = { counts, found: new Uint32Array(counts.length), points }
    this.lights = add(
      this.map,
      points,
      this.view.rise,
      this.options.onPick,
      this.options.view?.picked,
      // deck.gl has logged it.
      () => this.options.onProblem?.('lights'),
      getTheme(),
    )
    const play =
      !this.opening.signal.aborted && !matchMedia('(prefers-reduced-motion: reduce)').matches
    const view = this.setCounts(counts)!
    if (!play) return this.opening.abort()
    const { end, start: from } = this.origin
      ? spreadReach(points.distance, counts, view.locations)
      : { end: 45.2, start: 0.2 }
    const start = performance.now()
    const tick = () => {
      const t = (performance.now() - start) / 2600
      if (t >= 1) return this.skip()
      this.lights?.showWithin(from + (end - from) * t ** 2.2)
      this.frame = requestAnimationFrame(tick)
    }
    tick()
  }

  /** Marks where the visitor is and goes there, without opening any details. */
  showPosition({ latitude, longitude }: Position, label: string) {
    this.skip()
    this.mark([longitude, latitude], label)
    this.position.cameFromVisitor({ latitude, longitude })
    this.flyToStreet([longitude, latitude])
  }

  showSearch(target?: SearchTarget) {
    this.lights?.pick(target?.kind === 'location' ? target.location : undefined, 'search')
    if (!target || !this.crashes) return
    this.skip()
    const source = { search: true }
    if (target.kind === 'area') {
      const padding = this.padding()
      const bounds: Bounds = [...target.bounds]
      const zoom = this.map.cameraForBounds(bounds, { padding })?.zoom
      if (zoom === undefined) return
      // MapLibre fits a flat rectangle. Allow for the near edge widening as the map tilts.
      const fit = this.view.isFlat() || zoom <= START ? zoom : Math.max(START, zoom - 0.5)
      this.map.fitBounds(bounds, { ...flight(), maxZoom: Math.min(fit, 15.5), padding }, source)
    } else {
      const { positions } = this.crashes.points
      const i = target.location * 2
      // Its details bring a phone's sheet up to half the screen.
      this.flyToStreet([positions[i]!, positions[i + 1]!], source, this.sheet())
    }
  }

  private camera() {
    const { lat, lng } = this.map.getCenter()
    const { map } = this
    return [lat, lng, map.getZoom(), map.getBearing(), map.getPitch()]
      .map((value) => value.toFixed(5))
      .join()
  }

  private flyToStreet(center: [number, number], data?: object, sheet = 0) {
    const { bottom, left, right, top } = this.padding()
    const covered = Math.max(bottom, sheet + 10)
    const offset: [number, number] = [(left - right) / 2, (top - covered) / 2]
    this.map.flyTo({ ...flight(), center, offset, zoom: STREET }, data)
  }

  private hold(linked: NonNullable<CrashMap['linked']>) {
    this.linked = linked
    this.place()
    const release = () => {
      this.linked = undefined
      this.holding.abort()
    }
    for (const type of ['pointerdown', 'wheel', 'keydown', 'click']) {
      addEventListener(type, release, { capture: true, passive: true, signal: this.holding.signal })
    }
  }

  private mark(at: [number, number], label: string) {
    const element = document.createElement('div')
    element.className = 'you-are-here'
    element.setAttribute('aria-label', label)
    element.setAttribute('role', 'img')
    this.here?.marker.remove()
    // It lies on the map, so it tilts with the streets around it.
    const marker = new Marker({ element, pitchAlignment: 'map' })
    this.here = { at, marker: marker.setLngLat(at).addTo(this.map) }
  }

  private moving = () => {
    clearTimeout(this.settleTimer)
    cancelAnimationFrame(this.scaleFrame)
    if (this.crashes && performance.now() - this.lookedAt >= COUNT_INTERVAL) this.updateInView()
  }

  private padding() {
    const padding = around(this.covered)
    // Leave room for the floating search box above a phone's map.
    if (this.covered.bottom) padding.top += 54
    return padding
  }

  /** Puts the link's position in the middle of what the menu leaves. */
  private place() {
    const { bearing, latitude, longitude, zoom } = this.linked!
    const { bottom = 0, left = 0 } = this.covered
    const flat = this.view.isFlat()
    // easeTo constrains its target before applying the offset. On a flat map, put
    // the offset into the camera centre first so a link at an edge opens unchanged.
    if (zoom <= START) {
      const turn = flat ? 0 : limitedBearing(bearing, zoom, this.map.getMinZoom())
      const point = MercatorCoordinate.fromLngLat([longitude, latitude])
      const center = shifted(point, -left / 2, bottom / 2, zoom, turn).toLngLat()
      this.map.jumpTo({ bearing: turn, center, pitch: 0, zoom }, { search: true })
      return
    }
    this.map.easeTo(
      {
        bearing: flat ? 0 : bearing,
        center: [longitude, latitude],
        duration: 0,
        offset: [left / 2, -bottom / 2],
        // Set here, so the offset is worked out for the pitch the map ends with.
        pitch: this.view.pitchAt(zoom),
        zoom,
      },
      // The site's own move, which leaves a phone's sheet where it is.
      { search: true },
    )
  }

  private rescale(to: number) {
    cancelAnimationFrame(this.scaleFrame)
    const from = this.top
    if (from === undefined || from === to) return
    const start = performance.now()
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const tick = (now: number) => {
      const t = still ? 1 : Math.min(1, (now - start) / SCALE_FADE)
      const top = fadeTop(from, to, t)
      if (top !== this.top) {
        this.top = top
        this.lights?.setTop(top)
        this.options.onScale?.(top)
      }
      if (t < 1) this.scaleFrame = requestAnimationFrame(tick)
    }
    tick(start)
  }

  private resizeLimits() {
    const { map } = this
    const { clientHeight, clientWidth } = map.getContainer()
    const { constrain, minZoom } = limits(clientWidth, clientHeight, this.padding(), () =>
      map.getBearing(),
    )
    // A link rounds zoom to two decimal places. Keep a whole-province view through a resize.
    const previous = map.getMinZoom()
    const fitting = map.getZoom() <= previous + 0.005
    map.setTransformConstrain(constrain)
    map.setMinZoom(minZoom)
    if (fitting || map.getZoom() <= minZoom) {
      // A change to the folded sheet can arrive just as a flight starts.
      const refit = () => {
        if (
          !map.isMoving() &&
          (map.getZoom() <= map.getMinZoom() + 0.005 || Math.abs(map.getZoom() - previous) <= 0.005)
        ) {
          map.jumpTo({ bearing: 0, zoom: map.getMinZoom() }, { search: true })
        }
      }
      if (map.isMoving()) map.once('moveend', refit)
      else refit()
      return true
    }
    return false
  }

  private settle = () => {
    if (!this.crashes) return
    clearTimeout(this.settleTimer)
    // The tilt control makes a series of camera jumps, each with its own moveend.
    this.settleTimer = window.setTimeout(() => {
      if (this.map.isMoving()) return
      const view = this.updateInView()
      const counts = this.crashes!.counts
      this.rescale(scaleTop(Uint32Array.from(view.locations, (i) => counts[i]!)))
    }, COUNT_INTERVAL)
  }

  /** How much a phone's half-open sheet covers. A desktop's menu leaves the bottom clear. */
  private sheet() {
    return this.covered.bottom ? this.map.getContainer().clientHeight / 2 : 0
  }

  private shiftMap = () => {
    const shift = this.panelShift
    this.panelShift = 0
    if (shift) this.map.panBy([shift, 0], { duration: 0 })
  }

  private skip = () => {
    this.opening.abort()
    cancelAnimationFrame(this.frame)
    this.lights?.showWithin()
  }

  private updateInView(): InView {
    const { counts, found, points } = this.crashes!
    this.lookedAt = performance.now()
    const view = locateInView(points, counts, groundInView(this.map, this.covered), found)
    this.options.onInView?.(view)
    return view
  }
}

function flight() {
  return { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 2200 }
}

/** A little room inside the part of the map the menu leaves. */
function around({ bottom = 0, left = 0, right = 0, top = 0 }: CoveredEdges = {}) {
  return { bottom: bottom + 10, left: left + 10, right: right + 10, top: top + 10 }
}

function report({ onProblem }: MapOptions, problem: MapProblem, error: unknown) {
  console.error(error)
  onProblem?.(problem)
}
