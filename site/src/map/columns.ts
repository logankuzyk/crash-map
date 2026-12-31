import { WebMercatorViewport } from '@deck.gl/core'
import { DataFilterExtension, type DataFilterExtensionProps } from '@deck.gl/extensions'
import { ColumnLayer, TextLayer } from '@deck.gl/layers'
import type { Map } from 'maplibre-gl'

import type { Theme } from '../theme'
import { CRASH_COLOURS } from './colours'
import { columnHit } from './column-hit'
import { columnColour } from './frost'
import { coreRadius, type locations } from './lights'
import { LABELS_START } from './style'

const reveal = new DataFilterExtension({ filterSize: 1 })

type Points = ReturnType<typeof locations>
type Column = {
  at: [number, number]
  depth: number
  id: number
}

/** The centre-to-corner radius in pixels at the map centre. */
export function columnRadius(zoom: number) {
  return 2.5 + 6.5 * Math.min(1, Math.max(0, (zoom - 13) / 3.5))
}

export function columns(points: Points, counts: Uint32Array) {
  let data: Column[] = []
  let area: ReturnType<Map['getBounds']> | undefined
  let direction: number | undefined
  const format = new Intl.NumberFormat('en-CA')
  return (map: Map, rise: number, top: number, theme: Theme) => {
    const palette = CRASH_COLOURS[theme]
    const heightFor = (id: number) => Math.min(1.6, (counts[id]! / top) ** 0.7)
    const bounds = map.getBounds()
    const facing = Math.round(map.getBearing() / 15)
    const width = bounds.getEast() - bounds.getWest()
    // Keep extra Locations around the edges for pans. Rebuild on turns or a large change of scale.
    if (
      !area ||
      facing !== direction ||
      !area.contains(bounds.getNorthEast()) ||
      !area.contains(bounds.getSouthWest()) ||
      area.getEast() - area.getWest() > width * 6
    ) {
      const margin = bounds.getNorth() - bounds.getSouth()
      area = map.getBounds()
      area.extend([bounds.getWest() - width / 2, bounds.getSouth() - margin / 2])
      area.extend([bounds.getEast() + width / 2, bounds.getNorth() + margin / 2])
      direction = facing
      const sin = Math.sin((facing * Math.PI) / 12)
      const cos = Math.cos((facing * Math.PI) / 12)
      data = []
      for (let id = 0; id < counts.length; id++) {
        const n = counts[id]!
        if (!n) continue
        const x = points.positions[id * 2]!
        const y = points.positions[id * 2 + 1]!
        if (x < area.getWest() || x > area.getEast() || y < area.getSouth() || y > area.getNorth())
          continue
        data.push({
          at: [x, y],
          depth: points.y[id]! * cos - points.x[id]! * sin,
          id,
        })
      }
      data.sort((a, b) => a.depth - b.depth)
    }
    const zoom = map.getZoom()
    const { clientHeight: height, clientWidth } = map.getContainer()
    const { lat, lng } = map.getCenter()
    const metresPerPixel = (78271.5 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom
    const scale = Math.min(120, height * 0.15) * metresPerPixel * rise
    const radius = columnRadius(zoom) / 2 ** zoom
    const bars =
      rise > 0 &&
      new ColumnLayer<Column, DataFilterExtensionProps<Column> & { beforeId: string }>({
        angle: 30,
        beforeId: LABELS_START,
        data,
        diskResolution: 6,
        elevationScale: scale,
        extensions: [reveal],
        getElevation: (d) => heightFor(d.id),
        getFillColor: ({ id }) => columnColour(counts[id]!, top, theme),
        getFilterValue: ({ id }) => points.distance[id]!,
        getPosition: (d) => d.at,
        id: 'columns',
        material: palette.material,
        opacity: palette.columnOpacity * Math.min(1, rise * 2.5),
        parameters: { cullMode: 'back', depthCompare: 'less-equal', depthWriteEnabled: true },
        radius,
        radiusUnits: 'common',
        updateTriggers: { getElevation: top, getFillColor: [top, theme] },
      })
    const view = new WebMercatorViewport({
      bearing: map.getBearing(),
      height,
      latitude: lat,
      longitude: lng,
      pitch: map.getPitch(),
      width: clientWidth,
      zoom,
    })
    const raised = rise > 0.5
    const placed: { half: number; hitHalf: number; id: number; x: number; y: number }[] = []
    function pick(x: number, y: number, tolerance: number) {
      const label = placed.find((p) => Math.abs(x - p.x) < p.hitHalf && Math.abs(y - p.y) < 8)
      const elevation = (id: number) => scale * heightFor(id)
      return columnHit(view, data, radius, elevation, x, y, tolerance, label?.id)
    }
    const labels = (zoom > 14.8 ? data : [])
      .filter((d) => counts[d.id]! > 2 && bounds.contains(d.at))
      .sort((a, b) => counts[b.id]! - counts[a.id]!)
      .slice(0, 500)
      .flatMap((d) => {
        const n = counts[d.id]!
        const text = format.format(n)
        const at: [number, number, number] = [...d.at, raised ? scale * heightFor(d.id) : 0]
        const offset = raised ? -10 : -13 - coreRadius(n, zoom, top)
        if (raised) {
          const [x, cap] = view.project(at) as [number, number, number]
          const y = cap + offset
          const half = Math.max(16, text.length * 4 + 2)
          if (placed.some((p) => Math.abs(x - p.x) < half + p.half && Math.abs(y - p.y) < 17))
            return []
          placed.push({ half, hitHalf: text.length * 3.6 + 2, id: d.id, x, y })
        }
        return [{ at, id: d.id, offset, text }]
      })
    type Label = (typeof labels)[number]
    const numbers =
      zoom > 14.8 &&
      new TextLayer<Label, DataFilterExtensionProps<Label>>({
        characterSet: '0123456789,',
        data: labels,
        extensions: [reveal],
        fontFamily: 'Geist Variable',
        fontSettings: { sdf: true },
        fontWeight: 600,
        getColor: palette.label,
        getFilterValue: ({ id }) => points.distance[id]!,
        getPixelOffset: (d) => [0, d.offset],
        getPosition: (d) => d.at,
        getSize: 12,
        getText: (d) => d.text,
        id: 'counts',
        outlineColor: palette.labelHalo,
        outlineWidth: 3,
        parameters: { depthCompare: 'always', depthWriteEnabled: false },
      })
    /** The columns and counts up to this many kilometres out, or all of them. */
    function layers(within?: number) {
      const filter = {
        filterEnabled: within !== undefined,
        filterRange: [-1, within ?? 1] as [number, number],
      }
      return [bars && bars.clone(filter), numbers && numbers.clone(filter)]
    }
    return { layers, pick }
  }
}
