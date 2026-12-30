import type { LayersList } from '@deck.gl/core'
import { DataFilterExtension, type DataFilterExtensionProps } from '@deck.gl/extensions'
import { ScatterplotLayer } from '@deck.gl/layers'
import { MapboxOverlay } from '@deck.gl/mapbox'
import { type IControl, type Map as MapLibre, MercatorCoordinate } from 'maplibre-gl'

import { columns } from './columns'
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

// Ignore depth left by the background map on the shared canvas.
const flat = { depthCompare: 'always', depthWriteEnabled: false } as const
const reveal = new DataFilterExtension({ filterSize: 1 })

function opacity(z: number) {
  if (z < 8) return 0.5 - (0.14 * Math.max(0, z - 4)) / 4
  if (z < 10.5) return 0.36 + (0.14 * (z - 8)) / 2.5
  return Math.min(1, 0.5 + (z - 10.5) / 7)
}

export function addLights(
  map: MapLibre,
  points: ReturnType<typeof locations>,
  rise: () => number,
  onPick?: (location: number | undefined, source: 'map' | 'search') => void,
  selected?: number,
  /** deck.gl loads more of its code as it starts, and that can fail, so it draws nothing. */
  onFailed?: (error: Error) => void,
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

  function draw() {
    frame =
      rise() || map.getZoom() > 14.8
        ? drawColumns(map, rise(), top, data.attributes.getFillColor.value)
        : undefined
    render()
  }

  function render() {
    const zoom = map.getZoom()
    const layers: LayersList = [
      new Glow({
        antialiasing: false,
        beforeId: LABELS_START,
        data,
        extensions: [reveal],
        filterEnabled: distance !== undefined,
        filterRange: [-1, distance ?? 1],
        filterSoftRange: [-1, (distance ?? 1) * FULL],
        id: 'lights',
        opacity: opacity(zoom) * (1 - 0.75 * rise()),
        parameters: {
          ...flat,
          blendAlphaDstFactor: 'one',
          blendAlphaOperation: 'add',
          blendAlphaSrcFactor: 'zero',
          blendColorDstFactor: 'one',
          blendColorOperation: 'add',
          blendColorSrcFactor: 'src-alpha',
        },
        radiusScale: radiusScale(zoom),
        radiusUnits: 'pixels',
      }),
    ]
    if (frame) layers.push(frame.layers(distance === undefined ? undefined : distance * FULL))
    if (selected !== undefined && points.distance[selected]! <= (distance ?? Infinity)) {
      const i = selected
      layers.push(
        new ScatterplotLayer<number, UnderLabels>({
          beforeId: LABELS_START,
          data: [i],
          filled: false,
          getLineColor: [255, 255, 255],
          getLineWidth: 2,
          getPosition: [points.positions[2 * i]!, points.positions[2 * i + 1]!],
          getRadius: coreRadius(counts[i]!, zoom, top) + 6,
          id: 'picked',
          lineWidthUnits: 'pixels',
          parameters: flat,
          radiusUnits: 'pixels',
          stroked: true,
        }),
      )
    }
    overlay.setProps({ layers })
  }

  function pick(index: number | undefined, source: 'map' | 'search' = 'map') {
    selected = index
    onPick?.(index, source)
    draw()
  }

  map.on('click', (event) => {
    const { x, y } = event.point
    const pointer = event.originalEvent
    const touch = 'pointerType' in pointer && pointer.pointerType === 'touch'
    // Pressing the map has already ended the opening, so every light can be chosen.
    const hit = rise() ? frame?.pick(x, y, touch ? 16 : 8) : undefined
    if (hit !== undefined) return pick(hit)
    pick(nearest(points, counts, MercatorCoordinate.fromLngLat(event.lngLat), map.getZoom(), top))
  })
  map.on('move', draw)

  return {
    pick,
    selected: () => selected,
    setCounts(values: Uint32Array, white: number) {
      counts = values
      top = white
      data = lightData(points, counts, top)
      drawColumns = columns(points, counts)
      draw()
    },
    setTop(white: number) {
      top = white
      data = lightData(points, counts, top)
      draw()
    },
    showWithin(km?: number) {
      distance = km
      render()
    },
  }
}
