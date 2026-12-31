import type { LayersList } from '@deck.gl/core'
import { DataFilterExtension, type DataFilterExtensionProps } from '@deck.gl/extensions'
import { ScatterplotLayer } from '@deck.gl/layers'
import { MapboxOverlay } from '@deck.gl/mapbox'
import {
  type IControl,
  type Map as MapLibre,
  type MapMouseEvent,
  MercatorCoordinate,
} from 'maplibre-gl'

import type { Theme } from '../theme'
import { CRASH_COLOURS, INK_FLOOR } from './colours'
import { columnRadius, columns } from './columns'
import { lightOpacity } from './frost'
import { coreRadius, FULL, lightData, type locations, nearest, radiusScale } from './lights'
import { LABELS_START } from './style'

// deck.gl asks for this once it starts, which is after the crashes arrive. Asking now, by the same
// path, saves that round trip. deck.gl reports it if it can't load.
import('../../../node_modules/@luma.gl/webgl/dist/adapter/webgl-device.js').catch(() => {})

type UnderLabels = { beforeId: string }

class Glow extends ScatterplotLayer<unknown, DataFilterExtensionProps & UnderLabels> {
  static layerName = 'Glow'
  getShaders() {
    const shaders = super.getShaders()
    return {
      ...shaders,
      inject: {
        ...shaders.inject,
        'fs:DECKGL_FILTER_COLOR': `
          float distanceToCentre = length(geometry.uv);
          float centre = 1.0 - smoothstep(0.16, 0.34, distanceToCentre);
          float glow = 0.55 * pow(max(1.0 - distanceToCentre, 0.0), 2.2);
          color.a *= max(centre, glow);
        `,
      },
    }
  }
}

const inkFloor = [...INK_FLOOR.map((channel) => channel / 255), 0] as [
  number,
  number,
  number,
  number,
]

class Ink extends ScatterplotLayer<unknown, DataFilterExtensionProps & UnderLabels> {
  static layerName = 'Ink'
  draw(options: Parameters<ScatterplotLayer['draw']>[0]) {
    this.context.renderPass.setParameters({ blendConstant: inkFloor })
    super.draw(options)
  }
  getShaders() {
    const shaders = super.getShaders()
    return {
      ...shaders,
      inject: {
        ...shaders.inject,
        // Multiply the distance to the ink floor, so overlapping crashes stay blue.
        'fs:#main-end': 'fragColor.rgb = (vec3(1.0) - fragColor.rgb) * fragColor.a;',
        'fs:DECKGL_FILTER_COLOR': `
          float d = length(geometry.uv);
          float centre = 1.0 - smoothstep(0.22, 0.34, d);
          float bleed = 0.035 * pow(max(1.0 - d, 0.0), 2.0);
          color.a *= max(centre, bleed);
        `,
      },
    }
  }
}

// Ignore depth left by the background map on the shared canvas.
const flat = { depthCompare: 'always', depthWriteEnabled: false } as const
const ground = { depthCompare: 'less-equal', depthWriteEnabled: false } as const
const reveal = new DataFilterExtension({ filterSize: 1 })

export function addLights(
  map: MapLibre,
  points: ReturnType<typeof locations>,
  rise: () => number,
  onPick?: (location: number | undefined, source: 'map' | 'search') => void,
  selected?: number,
  /** deck.gl loads more of its code as it starts, and that can fail, so it draws nothing. */
  onFailed?: (error: Error) => void,
  theme: Theme = 'dark',
) {
  // deck.gl 9.4 reads transform.height, no longer public in MapLibre 6.
  if (!('transform' in map)) {
    const container = map.getContainer()
    Object.defineProperty(map, 'transform', {
      value: {
        get height() {
          return container.clientHeight
        },
      },
    })
  }
  // Clear MapLibre's depth before deck.gl draws on the same canvas.
  function clearDepth() {
    map.addLayer(
      {
        id: 'clear-depth',
        render(gl) {
          if (!rise()) return
          gl.depthMask(true)
          gl.clearDepth(1)
          gl.clear(gl.DEPTH_BUFFER_BIT)
        },
        renderingMode: '3d',
        type: 'custom',
      },
      LABELS_START,
    )
  }
  if (map.getLayer(LABELS_START)) clearDepth()
  else map.once('style.load', clearDepth)
  let started = false
  const overlay = new MapboxOverlay({
    // On the shared canvas, let MapLibre's cursor styles take over whenever no Location is hit.
    getCursor: () => '',
    interleaved: true,
    layers: [],
    // An error in one layer later leaves the rest drawing.
    onError: (error, layer) => {
      console.error(error)
      if (!started && !layer) onFailed?.(error)
    },
    onLoad: () => (started = true),
  })
  map.addControl(overlay as unknown as IControl)
  let drawColumns: ReturnType<typeof columns>
  let frame: ReturnType<typeof drawColumns> | undefined
  let counts: Uint32Array
  let top: number
  let data: ReturnType<typeof lightData>
  let distance: number | undefined
  const canvas = map.getCanvas()
  const listeners = new AbortController()
  let pointer: PointerEvent | undefined
  let hoverFrame = 0

  function draw() {
    frame = rise() || map.getZoom() > 14.8 ? drawColumns(map, rise(), top, theme) : undefined
    render()
    refreshCursor()
  }

  function render() {
    const zoom = map.getZoom()
    const raised = rise()
    const light = theme === 'light'
    const Light = light ? Ink : Glow
    const layers: LayersList = [
      new Light({
        antialiasing: false,
        beforeId: LABELS_START,
        data,
        extensions: [reveal],
        filterEnabled: distance !== undefined,
        filterRange: [-1, distance ?? 1],
        filterSoftRange: [-1, (distance ?? 1) * FULL],
        id: light ? 'ink' : 'lights',
        opacity: lightOpacity(zoom, theme) * (1 - 0.75 * raised),
        parameters: {
          ...flat,
          blendAlphaDstFactor: 'one',
          blendAlphaOperation: 'add',
          blendAlphaSrcFactor: 'zero',
          blendColorDstFactor: light ? 'one-minus-src' : 'one',
          blendColorOperation: 'add',
          blendColorSrcFactor: light ? 'constant' : 'src-alpha',
        },
        radiusMinPixels: light ? 3 : 0,
        radiusScale:
          radiusScale(zoom) * (light ? Math.min(1, 0.48 + Math.max(0, zoom - 5) * 0.085) : 1),
        radiusUnits: 'pixels',
      }),
    ]
    if (frame) layers.push(frame.layers(distance === undefined ? undefined : distance * FULL))
    if (selected !== undefined && points.distance[selected]! <= (distance ?? Infinity)) {
      const i = selected
      const { ring, ringHalo } = CRASH_COLOURS[theme]
      const lineWidth = light ? 2.5 : 2
      const haloWidth = 6
      const radius = coreRadius(counts[i]!, zoom, top) + 6
      // Leave room for the stroke, its soft edge and a gap outside the column's corners.
      const clearance = columnRadius(zoom) + (ringHalo ? haloWidth : lineWidth) / 2 + 3
      const outline = new ScatterplotLayer<number, UnderLabels>({
        beforeId: LABELS_START,
        data: [i],
        filled: false,
        getLineColor: ring,
        getLineWidth: lineWidth,
        // Use the actual ground depth, without deck.gl pulling the ring forward by layer order.
        getPolygonOffset: () => [0, 0],
        getPosition: [points.positions[2 * i]!, points.positions[2 * i + 1]!],
        getRadius: radius + Math.max(0, clearance - radius) * raised,
        id: 'picked',
        lineWidthUnits: 'pixels',
        // The clear-depth layer cleared the background, so only nearer columns hide the ring.
        parameters: raised > 0 ? ground : flat,
        radiusUnits: 'pixels',
        stroked: true,
      })
      if (ringHalo) {
        layers.push(
          outline.clone({ getLineColor: ringHalo, getLineWidth: haloWidth, id: 'picked-halo' }),
        )
      }
      layers.push(outline)
    }
    overlay.setProps({ layers })
  }

  function pick(index: number | undefined, source: 'map' | 'search' = 'map') {
    selected = index
    onPick?.(index, source)
    draw()
  }

  function locationAt(x: number, y: number, tolerance: number) {
    const hit = rise() ? frame?.pick(x, y, tolerance) : undefined
    return (
      hit ??
      nearest(
        points,
        counts,
        MercatorCoordinate.fromLngLat(map.unproject([x, y])),
        map.getZoom(),
        top,
      )
    )
  }

  function click(event: MapMouseEvent) {
    const { x, y } = event.point
    const press = event.originalEvent
    const touch = 'pointerType' in press && press.pointerType === 'touch'
    // Pressing the map has already ended the opening, so every light can be chosen.
    pick(locationAt(x, y, touch ? 16 : 8))
  }

  function refreshCursor() {
    if (!pointer || pointer.buttons || hoverFrame) return
    // A camera move or a recount can change the hit under a still pointer. Schedule from those
    // changes and pointer events, so a render by itself cannot schedule another lookup.
    // A lookup can take most of a frame in 3D, so wait for the map to stop.
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0
      if (!pointer || pointer.buttons || map.isMoving()) return
      const { clientX, clientY } = pointer
      const bounds = canvas.getBoundingClientRect()
      // The menu, controls or a notice can move over the canvas while the pointer stays still.
      const hit =
        document.elementFromPoint(clientX, clientY) === canvas &&
        locationAt(
          (clientX - bounds.left) / (bounds.width / canvas.offsetWidth || 1) - canvas.clientLeft,
          (clientY - bounds.top) / (bounds.height / canvas.offsetHeight || 1) - canvas.clientTop,
          8,
        ) !== undefined
      canvas.classList.toggle('is-over-location', hit)
    })
  }

  function clearCursor() {
    pointer = undefined
    canvas.classList.remove('is-over-location')
  }

  function trackPointer(event: PointerEvent) {
    if (event.pointerType === 'touch' || event.target !== canvas) return clearCursor()
    pointer = event
    if (event.buttons) canvas.classList.remove('is-over-location')
    else refreshCursor()
  }

  const { signal } = listeners
  for (const type of ['pointerenter', 'pointermove', 'pointerdown'] as const) {
    canvas.addEventListener(type, trackPointer, { passive: true, signal })
  }
  canvas.addEventListener('pointerleave', clearCursor, { signal })
  window.addEventListener('pointerup', trackPointer, { capture: true, passive: true, signal })
  window.addEventListener('pointercancel', clearCursor, { capture: true, signal })
  map.on('click', click)
  map.on('move', draw)
  map.on('moveend', refreshCursor)
  map.once('remove', () => {
    listeners.abort()
    cancelAnimationFrame(hoverFrame)
    clearCursor()
    map.off('click', click)
    map.off('move', draw)
    map.off('moveend', refreshCursor)
    map.off('style.load', clearDepth)
  })

  return {
    pick,
    selected: () => selected,
    setCounts(values: Uint32Array, white: number) {
      counts = values
      top = white
      data = lightData(points, counts, top, theme)
      drawColumns = columns(points, counts)
      draw()
    },
    setTheme(next: Theme) {
      theme = next
      data = lightData(points, counts, top, theme)
      draw()
    },
    setTop(white: number) {
      top = white
      data = lightData(points, counts, top, theme)
      draw()
    },
    showWithin(km?: number) {
      distance = km
      render()
    },
  }
}
