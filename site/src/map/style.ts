// The background map: near-black land, a navy sea and faint streets, so the crashes stand out.
// The style has no `glyphs`, so MapLibre draws labels in the page's own font.
import type {
  ExpressionSpecification,
  LayerSpecification,
  LineLayerSpecification,
  StyleSpecification,
} from 'maplibre-gl'

import {
  BORDER,
  HALO,
  HIGHWAY,
  LAND,
  PLACE_LABEL,
  SEA,
  STREET,
  STREET_LABEL,
  WATER_LABEL,
} from './colours'

export const SOURCE = 'background'

/** Crashes go just under this layer, so place names stay readable over them. */
export const LABELS_START = 'street-names'

const FONT = ['Geist Variable']
const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:en'], ['get', 'name']]

/** `tiles` is the background map file's `pmtiles://` address. */
export function backgroundStyle(tiles: string): StyleSpecification {
  return {
    layers: [
      { id: 'sea', paint: { 'background-color': SEA }, type: 'background' },
      fill('land', 'earth', LAND),
      fill('water', 'water', SEA),
      {
        filter: ['<=', 'kind_detail', 4],
        id: 'borders',
        paint: {
          'line-color': BORDER,
          'line-dasharray': [3, 3],
          'line-opacity': 0.7,
          'line-width': 0.8,
        },
        source: SOURCE,
        'source-layer': 'boundaries',
        type: 'line',
      },
      road('streets', ['minor_road', 'other'], STREET, [0, 0.3, 2.4], 12),
      road('main-streets', ['major_road'], STREET, [0.2, 0.7, 3.4], 7),
      road('highways', ['highway'], HIGHWAY, [0.5, 1.3, 5]),
      {
        filter: ['in', 'kind', 'highway', 'major_road', 'minor_road'],
        id: LABELS_START,
        layout: {
          'symbol-placement': 'line',
          'text-field': NAME,
          'text-font': FONT,
          'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 17, 13],
        },
        minzoom: 14.5,
        paint: { 'text-color': STREET_LABEL, 'text-halo-color': HALO, 'text-halo-width': 1.4 },
        source: SOURCE,
        'source-layer': 'roads',
        type: 'symbol',
      },
      {
        // Lakes, bays and rivers, but never streams.
        filter: ['all', ['has', 'name'], ['!in', 'kind', 'stream', 'ditch', 'drain', 'canal']],
        id: 'water-names',
        layout: {
          'text-field': NAME,
          'text-font': FONT,
          'text-letter-spacing': 0.1,
          'text-max-width': 6,
          'text-size': 11,
        },
        minzoom: 8,
        paint: { 'text-color': WATER_LABEL },
        source: SOURCE,
        'source-layer': 'water',
        type: 'symbol',
      },
      {
        filter: ['==', 'kind', 'locality'],
        id: 'place-names',
        layout: {
          'symbol-sort-key': ['-', 0, ['coalesce', ['get', 'population_rank'], 0]],
          'text-field': NAME,
          'text-font': FONT,
          'text-max-width': 7,
          'text-padding': 8,
          'text-size': ['interpolate', ['linear'], ['zoom'], 5, 10, 12, 15],
        },
        maxzoom: 15,
        paint: { 'text-color': PLACE_LABEL, 'text-halo-color': HALO, 'text-halo-width': 1.6 },
        source: SOURCE,
        'source-layer': 'places',
        type: 'symbol',
      },
    ],
    // The file has full detail in seven areas only. Elsewhere the tiles stop at zoom 12, and
    // `sparse` has MapLibre enlarge the nearest one above a tile the file leaves out.
    sources: { [SOURCE]: { sparse: true, type: 'vector', url: tiles } as VectorSource },
    version: 8,
  }
}

type VectorSource = StyleSpecification['sources'][string]

function fill(id: string, layer: string, color: string): LayerSpecification {
  return {
    filter: ['==', '$type', 'Polygon'],
    id,
    paint: { 'fill-color': color },
    source: SOURCE,
    'source-layer': layer,
    type: 'fill',
  }
}

/** Widths at zooms 6, 11 and 15, growing five times over by 18. */
function road(
  id: string,
  kinds: string[],
  color: string,
  [far, middle, near]: [number, number, number],
  minzoom = 0,
): LineLayerSpecification {
  return {
    filter: ['in', 'kind', ...kinds],
    id,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    minzoom,
    paint: {
      'line-color': color,
      'line-width': [
        'interpolate',
        ['exponential', 1.6],
        ['zoom'],
        6,
        far,
        11,
        middle,
        15,
        near,
        18,
        near * 5,
      ],
    },
    source: SOURCE,
    'source-layer': 'roads',
    type: 'line',
  }
}
