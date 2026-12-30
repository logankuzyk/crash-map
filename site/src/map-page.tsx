import crashUrl from '@data/crashes.bin.gz?url'
import { years } from '@data/edition.json'
import words from '@words'
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { readAddress, useAddress } from './address'
import { countByMonth, createCounter } from './count'
import type { Period } from './crash-graph'
import { crashLoader } from './crash-load'
import { type Crashes, loadCrashes } from './crashes'
import { activeFilterCount, DEFAULT_FILTERS, type FilterState, sameFilters } from './filters'
import { findLocation, writeView } from './links'
import { locationDetails } from './location-details'
import { ColourKey } from './map/colour-key'
import { MapControls } from './map/controls'
import { type CrashMap, type MapProblem, openMap, type SavedView } from './map/crash-map.ts'
import type { InView } from './map/in-view'
import { type ChosenLocation, type Height, Menu, phoneQuery, useFoldedHeight } from './menu'
import { Notice } from './notice'
import { type Ranking, rankLocations } from './rank'
import { SearchBox } from './search-box'
import { type SearchRow, targetFor } from './search-results'
import { makeShare } from './share-text'
import { useSearch } from './use-search'
import type { Words } from './words-shape.ts'

/** The least time between two graphs while the map moves, in milliseconds. */
const GRAPH_INTERVAL = 500

function subscribe(change: () => void) {
  const media = matchMedia(phoneQuery)
  media.addEventListener('change', change)
  return () => media.removeEventListener('change', change)
}

/** Why the map is blank, beside it or in its place. Always on the page, so it is heard once. */
export function MapNotice({
  edges,
  problem,
  retry,
  to,
}: {
  /** Where the menu leaves the map, as the colour key sits. */
  edges?: { bottom: number | string; left: number }
  problem?: MapProblem
  retry: () => void
  to?: () => HTMLElement | null | undefined
}) {
  const { errors } = words
  return (
    <div aria-live="polite" className="map-notice" data-problem={problem} style={edges}>
      {problem === 'background-map' && (
        <Notice retry={retry} to={to}>
          {errors.background_map}
        </Notice>
      )}
      {problem === 'no-webgl' && <Notice>{errors.no_webgl}</Notice>}
    </div>
  )
}

/** Measured with whether it's folded, so the map can tell a fold from a new window size. */
function panelEdge(panel: HTMLElement) {
  return { folded: 'folded' in panel.dataset, left: panel.getBoundingClientRect().right }
}

export function MapPage({ words }: { words: Words['map'] }) {
  const backgroundMap = import.meta.env.BACKGROUND_MAP_URL
  const phone = useSyncExternalStore(
    subscribe,
    () => matchMedia(phoneQuery).matches,
    () => false,
  )
  const [folded, fold] = useState(false)
  const [height, resize] = useState<Height>(0)
  const { measure, pixels: foldedHeight } = useFoldedHeight()
  const panel = useRef<HTMLElement>(null)
  const [edge, setEdge] = useState({ folded: false, left: 0 })
  useEffect(() => {
    const element = panel.current
    if (!element) return
    const update = () => {
      const next = panelEdge(element)
      setEdge((edge) => (edge.left === next.left && edge.folded === next.folded ? edge : next))
    }
    const observer = new ResizeObserver(update)
    observer.observe(element)
    update()
    return () => observer.disconnect()
  }, [phone])
  const covered = useMemo(
    () => (phone ? { bottom: foldedHeight, left: 0 } : { bottom: 0, ...edge }),
    [phone, edge, foldedHeight],
  )
  // What the address asked for as the page opened.
  const [link] = useState(() => readAddress(years))
  // Its Location waits for the crashes.
  const linkedPlace = useRef(link?.location)
  const [filters, setFilters] = useState(link?.filters ?? DEFAULT_FILTERS)
  const [across, setAcross] = useState<number>()
  const [inView, setInView] = useState<{
    graph?: ReturnType<typeof countByMonth>
    total: number
  }>()
  const [period, setPeriod] = useState<Period>()
  const applied = useRef<{
    crashes: Crashes
    filters: FilterState
    perLocation: Uint32Array
  }>(undefined)
  const [ranking, setRanking] = useState<Ranking>()
  const [outside, setOutside] = useState(false)
  const [moving, setMoving] = useState(false)
  const recount = useRef<(filters: FilterState) => void>(undefined)
  const graphedAt = useRef(0)
  const report = useEffectEvent((crashMap: CrashMap, view: InView) => {
    const data = applied.current
    if (data && !crashMap.map.isMoving()) {
      const next = rankLocations(view.locations, data.perLocation)
      setRanking((previous) =>
        previous?.tied === next.tied &&
        previous.places.length === next.places.length &&
        next.places.every(
          ({ count, location }, i) =>
            count === previous.places[i]!.count && location === previous.places[i]!.location,
        )
          ? previous
          : next,
      )
    }
    const graphed = data && activeFilterCount(data.filters) > 0
    // Sixty bars are slow to lay out again, so they follow a moving map less often than the count.
    const wait = graphed && moving && performance.now() - graphedAt.current < GRAPH_INTERVAL
    if (!wait) graphedAt.current = performance.now()
    const graph =
      graphed && !wait ? countByMonth(data.crashes, years, view.locations, data.filters) : undefined
    setInView((previous) => {
      if (wait) return { graph: previous?.graph, total: view.total }
      return !graph && !previous?.graph && previous?.total === view.total
        ? previous
        : { graph, total: view.total }
    })
    const { lat, lng } = crashMap.middle()
    // The Edition has regional totals but no boundaries. Approximate the Lower Mainland.
    setOutside(!(lat > 48.95 && lat < 49.9 && lng > -123.6 && lng < -121.2))
  })
  const initial = useEffectEvent(() => ({ covered, filters }))
  const { title } = words
  const [active, setActive] = useState<{ crashes: Crashes; map: CrashMap }>()
  // Kept while the map opens again, so the details stay.
  const [crashes, setCrashes] = useState<Crashes>()
  const crashFile = useRef<Promise<Crashes>>(undefined)
  const [crashesFailed, setCrashesFailed] = useState(false)
  const loadCrashesAgain = useRef<() => void>(undefined)
  const [problem, setProblem] = useState<Exclude<MapProblem, 'lights'>>()
  const [lightsFailed, setLightsFailed] = useState(false)
  /** The map that is open, before the crashes arrive too. */
  const opened = useRef<CrashMap>(undefined)
  const [controlled, setControlled] = useState<CrashMap>()
  const search = useSearch(crashes, active?.map)
  const [location, setLocation] = useState<number>()
  const listed = location === undefined && (phone ? height !== 0 : !folded)
  const askRankedNames = useEffectEvent((places: Ranking['places']) => {
    search.rank(places.map(({ location }) => location))
  })
  useEffect(() => {
    if (active && listed && ranking?.places.length) askRankedNames(ranking.places)
  }, [active, listed, ranking])
  const [chosen, setChosen] = useState<string>()
  const pending = useRef<SearchRow['target']>(undefined)
  function choose(text: string, row?: SearchRow) {
    setChosen(row && text)
    if (!row) setFilters(DEFAULT_FILTERS)
    else if (row.filters) setFilters(row.filters)
    // The map fits a Place above the folded sheet.
    if (row?.target) resize(0)
    if (active) active.map.showSearch(targetFor(row?.target, active.crashes))
    else pending.current = row?.target
  }
  const giveUp = useEffectEvent(() => {
    if (!pending.current) return
    pending.current = undefined
    setChosen(undefined)
  })
  function changeFilters(patch: Partial<FilterState>) {
    setChosen(undefined)
    setFilters((current) => ({ ...current, ...patch }))
  }
  const [scale, setScale] = useState<number>()

  const container = useRef<HTMLDivElement>(null)
  // Set when the map has to be opened again.
  const [view, setView] = useState<SavedView>()
  const focused = useRef(false)
  useEffect(() => {
    const crashMap = openMap(container.current!, {
      backgroundMap,
      // The first fit runs before the panel's ResizeObserver.
      covered: panel.current ? panelEdge(panel.current) : initial().covered,
      link,
      onInView: (view) => {
        if (crashMap) report(crashMap, view)
      },
      onLost: (view) => {
        // The controls sit beside the map, and both are about to go.
        const { activeElement } = document
        focused.current = !!activeElement?.closest('.map, .map-controls')
        setView(view)
      },
      onPick: (index, source) => {
        if (source === 'map') setChosen(undefined)
        setLocation(index)
        // Choosing a Location opens the menu to show its details.
        if (index !== undefined) {
          fold(false)
          resize(0.5)
          if (source === 'map') crashMap?.reveal(index)
        }
      },
      onProblem: (problem) => {
        if (problem === 'lights') setLightsFailed(true)
        else setProblem(problem)
      },
      onScale: setScale,
      title,
      view,
    })
    if (!crashMap) return
    opened.current = crashMap
    // The controls don't need the crashes, so they come with the map.
    setControlled(crashMap)
    if (focused.current) crashMap.map.getCanvas().focus()
    crashMap.map.on('movestart', (event) => {
      if (!('search' in event)) resize(0)
      setMoving(true)
    })
    crashMap.map.on('moveend', () => setMoving(false))
    // Using the map before the crashes arrive gives up the search that waits for them.
    crashMap.map.on('mousedown', giveUp)
    crashMap.map.on('touchstart', giveUp)
    const show = ([crashes, { addLights }]: [Crashes, typeof import('./map/overlay')]) => {
      setCrashes(crashes)
      const count = createCounter(crashes, years)
      const start = initial()
      crashMap.setCovered(start.covered)
      const result = count(start.filters)
      setAcross(result.total)
      applied.current = { crashes, filters: start.filters, perLocation: result.perLocation }
      crashMap.showCrashes(addLights, crashes, result.perLocation)
      recount.current = (filters) => {
        const next = count(filters)
        applied.current = { crashes, filters, perLocation: next.perLocation }
        crashMap.setCounts(next.perLocation)
        setAcross(next.total)
      }
      const place = linkedPlace.current
      linkedPlace.current = undefined
      const linked = place && findLocation(place, crashes)
      if (linked !== undefined) crashMap.pick(linked)
      if (pending.current) {
        crashMap.showSearch(targetFor(pending.current, crashes))
        pending.current = undefined
      }
      setActive({ crashes, map: crashMap })
      if (import.meta.env.DEV)
        Object.assign(window, {
          crashMap,
          filter: (patch: Partial<FilterState>) => setFilters({ ...DEFAULT_FILTERS, ...patch }),
        })
    }
    // The lights' code arrives with the crashes: without it there is nothing to show them with.
    const loader = crashLoader(
      () => {
        crashFile.current ??= loadCrashes(crashUrl)
        return Promise.all([crashFile.current, import('./map/overlay')])
      },
      show,
      (error, showing) => {
        console.error(error)
        if (showing) return setLightsFailed(true)
        crashFile.current = undefined
        setCrashesFailed(true)
      },
    )
    // A map opened again tries again too.
    setCrashesFailed(false)
    setLightsFailed(false)
    loader.load()
    loadCrashesAgain.current = loader.load
    return () => {
      loader.stop()
      loadCrashesAgain.current = undefined
      opened.current = undefined
      setControlled(undefined)
      applied.current = undefined
      recount.current = undefined
      setActive(undefined)
      crashMap.remove()
    }
  }, [backgroundMap, link, title, view])
  function retryCrashes() {
    setCrashesFailed(false)
    loadCrashesAgain.current?.()
  }
  /** Opens the map again where it is, with the crashes it already has. */
  function reopen() {
    const crashMap = opened.current
    if (!crashMap) return
    focused.current = !!document.activeElement?.closest('.map-notice')
    setView(crashMap.save())
  }
  // MapLibre doesn't ask again for a tile it is showing, and `refreshTiles` leaves a failed one
  // waiting forever. If the file's header never arrived, there are no tiles to ask for at all.
  function retryMap() {
    setProblem(undefined)
    reopen()
  }
  // From when the map opens, so it doesn't miss a fold while the crashes load.
  useEffect(() => controlled?.setCovered(covered), [controlled, covered])
  useEffect(() => recount.current?.(filters), [filters])
  useAddress(active, filters, location, covered)
  const askName = useEffectEvent((location: number, filters: FilterState) =>
    search.name({ filters, location }),
  )
  useEffect(() => {
    if (location !== undefined) askName(location, filters)
  }, [location, filters])
  const count = useMemo(
    () =>
      crashes && location !== undefined
        ? locationDetails(crashes, location, years, filters)
        : undefined,
    [crashes, location, filters],
  )
  function close() {
    active?.map.pick()
    setLocation(undefined)
    setChosen(undefined)
  }
  const escape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || location === undefined) return
    if (document.querySelector('.share-button[data-open]')) return
    // With the search list open, Escape closes that first.
    if (document.querySelector('.search-box [aria-expanded="true"]')) return
    close()
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => escape(event)
    // Before the sheet, which takes Escape for itself.
    document.addEventListener('keydown', listen, true)
    return () => document.removeEventListener('keydown', listen, true)
  }, [])
  const named = search.named?.location === location ? search.named : undefined
  const currentRank = named && sameFilters(named.filters, filters) ? named : undefined
  const details: ChosenLocation | undefined = count && {
    close,
    count,
    failed: search.failed,
    municipalityRank: currentRank?.municipalityRank,
    name: named,
    rankPending: !currentRank,
    retry: search.retry,
    showParking: () => changeFilters({ includeParking: true }),
  }
  const sharing =
    active &&
    (() => {
      const { crashes, map } = active
      const indices =
        location === undefined ? Uint32Array.from(crashes.latitudes, (_, i) => i) : [location]
      const { byYear } = countByMonth(crashes, years, indices, filters)
      const query = writeView(
        location === undefined
          ? { ...map.linkView(), filters }
          : {
              filters,
              location: {
                latitude: crashes.latitudes[location]! / 1e6,
                longitude: crashes.longitudes[location]! / 1e6,
              },
            },
      )
      return makeShare({ byYear, filters, place: details?.name, query, years })
    })
  return (
    <main className="app">
      <Menu
        across={across}
        crashLoad={
          lightsFailed
            ? { failed: true, retry: reopen }
            : crashes || problem === 'no-webgl'
              ? undefined
              : { failed: crashesFailed, retry: retryCrashes }
        }
        filters={filters}
        folded={folded}
        foldedHeight={foldedHeight}
        graphCounts={inView?.graph}
        height={height}
        location={details}
        measure={measure}
        moving={moving}
        onFilterChange={changeFilters}
        onPeriodChange={setPeriod}
        outside={outside}
        panel={panel}
        period={period}
        phone={phone}
        ranked={
          active &&
          ranking && {
            failed: search.failed,
            moving,
            names: search.ranked,
            onChoose: (location) => {
              setChosen(undefined)
              active.map.showSearch({ kind: 'location', location })
            },
            ranking,
            retry: search.retry,
          }
        }
        reset={() => changeFilters(DEFAULT_FILTERS)}
        resize={resize}
        search={<SearchBox chosen={chosen} onChoose={choose} phone={phone} search={search} />}
        sharing={sharing}
        toggle={() => fold(!folded)}
        total={inView?.total}
      />
      <div className="map" ref={container} />
      <MapNotice
        edges={{
          bottom: phone && height !== 0 ? `${height * 100}dvh` : covered.bottom,
          left: covered.left,
        }}
        problem={problem}
        retry={retryMap}
        to={() => opened.current?.map.getCanvas()}
      />
      {scale !== undefined && controlled && (
        <ColourKey
          bottom={phone && height !== 0 ? `calc(${height * 100}dvh + 10px)` : undefined}
          covered={covered}
          crashMap={controlled}
          top={scale}
          words={words.key}
        />
      )}
      {controlled && <MapControls crashMap={controlled} words={words} />}
    </main>
  )
}
