# Background map

`bc.pmtiles` holds the Protomaps vector tiles behind the Crashes. It covers
British Columbia through zoom 12, with extra detail at zooms 13–15 in the
Lower Mainland, Greater Victoria, Nanaimo, the Okanagan, Kamloops, Prince
George, and Courtenay and Campbell River. Outside those seven areas the map
must enlarge the zoom 12 tiles when a visitor zooms further in.

## Rebuild

Install the [PMTiles CLI](https://docs.protomaps.com/pmtiles/cli) with
`brew install pmtiles`. The command was built for PMTiles 1.31.2.
Leave at least 3.4 GB free on the output disk.

```bash
uv run build-background-map
uv run build-background-map --build 20261224
```

The first command picks the newest date in the
[Protomaps build index](https://build-metadata.protomaps.dev/builds.json).
Pass `--build YYYYMMDD` to use a specific daily build. The command downloads
the tile ranges it needs, merges them, and verifies the result. The archive
must be smaller than 512,000,000 bytes so Cloudflare can cache it.

The archive and its `background-map.json` go in
`../crash-map-data/background-map/` beside the main checkout, or under
`$CRASH_MAP_DATA/background-map/`. The JSON records the build date, size in
bytes and SHA-256 of the archive. The two files are replaced separately.
The archive is replaced last, so if installation is interrupted, use the hash
to confirm that the JSON describes the archive on disk. The build only writes
local files. Uploading to Cloudflare R2 is a separate step:
[publishing.md](publishing.md#upload-a-new-background-map).

## On the site

The site loads the archive from the address in `BACKGROUND_MAP_URL`, set when
it is built:

```bash
BACKGROUND_MAP_URL=https://tiles.example.com/bc.pmtiles npm run build
```

Without it the address is `/background-map/bc.pmtiles`, which `npm run dev`
and `npm run preview` serve from `crash-map-data/background-map/bc.pmtiles`,
or `$CRASH_MAP_DATA/background-map/bc.pmtiles`, answering range requests as
the real host does. A build never needs or copies the archive, so CI builds
without it. Wherever it is hosted must answer range requests, and allow the
site's origin with CORS if it is on another one.

Where the archive leaves out a tile, the site answers MapLibre with a 404 and
the source is `sparse`, so MapLibre enlarges the nearest tile above it. pmtiles'
`errorOnMissingTile` isn't used: MapLibre reports each of its errors as a map
error and only fills the gap with a tile it has already loaded. Finding out that
a tile is missing reads only the archive's directories, which are kept after the
first read, and tiles enlarged into many are kept so each is read once. See
`site/src/map/tiles.ts`.

## Boundary

The [British Columbia boundary](../crash_import/bc-boundary.geojson) comes from
[OpenStreetMap relation 390867](https://www.openstreetmap.org/relation/390867),
downloaded as [GeoJSON from OpenStreetMap France](https://polygons.openstreetmap.fr/get_geojson.py?id=390867&params=0)
on December 25, 2026. It includes coastal waters and islands. Boundary data
© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.

To make the checked-in boundary, a one-off Python run used Shapely and
pyproj (`uv run --no-project --with shapely --with pyproj python`):

1. Project the relation from WGS 84 (EPSG:4326) to BC Albers (EPSG:3005), in metres.
2. Simplify with a 750 m tolerance and preserve topology. Buffer outward by
   4,000 m with four segments per quarter circle to keep tiles at the border.
3. Project back to WGS 84, orient exterior rings counterclockwise and round
   coordinates to five decimal places. Check that the resulting MultiPolygon
   is valid and still covers the source geometry in BC Albers.

The site also reads this file, to tell whether "Use my location" found someone
in BC (`site/src/map/bc.ts`). It takes the 4 km buffer back off, and cuts the
United States off with a short line along the 49th parallel and through the
straits, so the border is right to about a kilometre.
