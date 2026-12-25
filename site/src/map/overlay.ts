import type { Layer } from '@deck.gl/core'
import { DataFilterExtension, type DataFilterExtensionProps } from '@deck.gl/extensions'
import { ScatterplotLayer } from '@deck.gl/layers'
import { MapboxOverlay } from '@deck.gl/mapbox'
import { type IControl, type Map as MapLibre, MercatorCoordinate } from 'maplibre-gl'

import type { Crashes } from '../crashes'
import { scaleTop } from './frost'
import { coreRadius, lightData, locations, nearest, radiusScale } from './lights'
import { LABELS_START } from './style'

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
  crashes: Crashes,
  onPick?: (location: number | undefined) => void,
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
  const overlay = new MapboxOverlay({ interleaved: true, layers: [] })
  map.addControl(overlay as unknown as IControl)
  const points = locations(crashes)
  let selected: number | undefined
  let counts: Uint32Array
  let top: number
  let data: ReturnType<typeof lightData>
  let distance: number | undefined

  function draw() {
    const zoom = map.getZoom()
    const layers: Layer[] = [
      new Glow({
        antialiasing: false,
        beforeId: LABELS_START,
        data,
        extensions: [reveal],
        filterEnabled: distance !== undefined,
        filterRange: [-1, distance ?? 1],
        filterSoftRange: [-1, (distance ?? 1) * 0.72],
        id: 'lights',
        opacity: opacity(zoom),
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
    if (selected !== undefined) {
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

  function pick(index: number | undefined) {
    selected = index
    onPick?.(index)
    draw()
  }

  map.on('click', (event) =>
    pick(nearest(points, counts, MercatorCoordinate.fromLngLat(event.lngLat), map.getZoom(), top)),
  )
  map.on('zoom', draw)

  return {
    showWithin(km?: number) {
      distance = km
      draw()
    },
    update(values: Uint32Array, white = scaleTop(values)) {
      counts = values
      top = white
      data = lightData(points, counts, top)
      if (selected !== undefined && !counts[selected]) pick(undefined)
      else draw()
    },
  }
}
