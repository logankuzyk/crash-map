import { WebMercatorViewport } from '@deck.gl/core'
import { ColumnLayer, TextLayer } from '@deck.gl/layers'
import type { Map } from 'maplibre-gl'

import { coreRadius, type locations } from './lights'
import { LABELS_START } from './style'

type Points = ReturnType<typeof locations>
type Column = {
  at: [number, number]
  depth: number
  fill: [number, number, number]
  height: number
  id: number
}

export function columns(points: Points, counts: Uint32Array, top: number, colours: Uint8Array) {
  let data: Column[] = []
  let area: ReturnType<Map['getBounds']> | undefined
  let direction: number | undefined
  const format = new Intl.NumberFormat('en-CA')
  return (map: Map, rise: number) => {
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
        const c = id * 4
        data.push({
          at: [x, y],
          depth: points.y[id]! * cos - points.x[id]! * sin,
          fill: [colours[c]!, colours[c + 1]!, colours[c + 2]!],
          height: Math.min(1.6, (n / top) ** 0.7),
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
    const bars =
      rise > 0 &&
      new ColumnLayer<Column, { beforeId: string }>({
        angle: 30,
        beforeId: LABELS_START,
        data,
        diskResolution: 6,
        elevationScale: scale,
        getElevation: (d) => d.height,
        getFillColor: (d) => d.fill,
        getPosition: (d) => d.at,
        id: 'columns',
        material: { ambient: 0.62, diffuse: 0.5, shininess: 12, specularColor: [40, 48, 60] },
        opacity: 0.86 * Math.min(1, rise * 2.5),
        parameters: { cullMode: 'back', depthCompare: 'less-equal', depthWriteEnabled: true },
        pickable: true,
        radius: (2.5 + 6.5 * Math.min(1, Math.max(0, (zoom - 13) / 3.5))) / 2 ** zoom,
        radiusUnits: 'common',
      })
    if (zoom <= 14.8) return bars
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
    const placed: { half: number; x: number; y: number }[] = []
    const labels = data
      .filter((d) => counts[d.id]! > 2 && bounds.contains(d.at))
      .sort((a, b) => counts[b.id]! - counts[a.id]!)
      .slice(0, 500)
      .flatMap((d) => {
        const n = counts[d.id]!
        const text = format.format(n)
        const at: [number, number, number] = [...d.at, raised ? scale * d.height : 0]
        if (raised) {
          const [x, y] = view.project(at) as [number, number, number]
          const half = Math.max(16, text.length * 4 + 2)
          if (placed.some((p) => Math.abs(x - p.x) < half + p.half && Math.abs(y - p.y) < 17))
            return []
          placed.push({ half, x, y })
        }
        return [{ at, offset: raised ? -10 : -13 - coreRadius(n, zoom, top), text }]
      })
    return [
      bars,
      new TextLayer<(typeof labels)[number]>({
        characterSet: '0123456789,',
        data: labels,
        fontFamily: 'Geist Variable',
        fontSettings: { sdf: true },
        fontWeight: 600,
        getColor: [236, 239, 244],
        getPixelOffset: (d) => [0, d.offset],
        getPosition: (d) => d.at,
        getSize: 12,
        getText: (d) => d.text,
        id: 'counts',
        outlineColor: [5, 7, 10, 230],
        outlineWidth: 3,
        parameters: { depthCompare: 'always', depthWriteEnabled: false },
      }),
    ]
  }
}
