import { firstYear, lastYear, years } from '@data/edition.json'
import { Button } from '@ui-sdk/react/button'
import { Drawer, DrawerContent, DrawerHandle, DrawerTitle } from '@ui-sdk/react/drawer'
import words from '@words'
import {
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import type { countByMonth } from './count'
import { CrashGraph, type Period } from './crash-graph'
import { FilterControls } from './filter-controls'
import { activeFilterCount, filterKey, type FilterState, sameFilters } from './filters'
import { Leaving } from './leaving'
import { linked } from './linked'
import type { Coordinates } from './links'
import {
  heardLine,
  type LocationCount,
  municipalityRankLine,
  standoutLine,
} from './location-details'
import type { MunicipalityRank } from './municipality-rank'
import { Notice } from './notice'
import { RankedList, type RankedListProps } from './ranked-list'
import type { LocationName } from './search-worker'
import { Share, type Sharing } from './share'
import { fill } from './words-shape'

const { errors, loading, map, site } = words
const number = new Intl.NumberFormat('en-CA')

export function useFoldedHeight() {
  const [pixels, setPixels] = useState(104)
  const measure = useCallback((body: HTMLDivElement | null) => {
    if (!body) return
    const rows = body.querySelectorAll<HTMLElement>('.grip, .sheet-first-row, .attribution')
    const update = () => {
      const padding = parseFloat(getComputedStyle(body).paddingBottom)
      const height = [...rows].reduce((sum, row) => sum + row.offsetHeight, padding)
      setPixels(Math.min(Math.ceil(height), Math.floor(innerHeight * 0.45)))
    }
    const observer = new ResizeObserver(update)
    rows.forEach((row) => observer.observe(row))
    window.addEventListener('resize', update)
    update()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])
  return { measure, pixels }
}

export const phoneQuery = '(max-width: 760px), (pointer: coarse) and (max-height: 500px)'
export type Height = 0 | 0.5 | 0.9

export function countLine(total: number, filtered: boolean) {
  const message = filtered
    ? total === 1
      ? map.filtered_one
      : map.filtered
    : total === 1
      ? map.one
      : map.count
  return fill(message, { count: number.format(total), first_year: firstYear, last_year: lastYear })
}

function Credit({ phone }: { phone: boolean }) {
  return (
    <footer className="attribution">
      {phone ? map.phone_credit : map.credit}
      {map.separator}
      {linked(map.attribution)}
      {map.separator}
      <a href="/about.html">{map.about}</a>
    </footer>
  )
}

function LocationLines({ children }: { children: ReactNode }) {
  return (
    <div className="location-lines">
      <div>{children}</div>
      <svg aria-hidden="true" fill="none" height="18" viewBox="0 0 24 24" width="18">
        <path
          d="M9 18h6M10 21.5h4M8.5 14.5A6.5 6.5 0 1 1 15.5 14.5c-.6.5-.9 1.2-.9 2V18H9.4v-1.5c0-.8-.3-1.5-.9-2Z"
          stroke="currentColor"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </svg>
    </div>
  )
}

/** A chosen Location, shown in the count's place. */
export interface ChosenLocation {
  close: () => void
  coordinates: Coordinates
  count: LocationCount
  /** The names file didn't load. */
  failed: boolean
  /** The filters the rank is for. A change of filters keeps the old card until the new rank arrives. */
  linesFor?: FilterState
  municipalityRank?: MunicipalityRank
  /** Undefined while the names file loads. */
  name?: LocationName
  retry: () => void
  showParking: () => void
}

interface MenuProps {
  across?: number
  /** Set until the crashes arrive. */
  crashLoad?: { failed: boolean; retry: () => void }
  filters: FilterState
  folded: boolean
  foldedHeight: number
  graphCounts?: ReturnType<typeof countByMonth>
  height: Height
  location?: ChosenLocation
  measure?: ReturnType<typeof useFoldedHeight>['measure']
  moving: boolean
  onFilterChange: (patch: Partial<FilterState>) => void
  onPeriodChange?: (period: Period) => void
  outside: boolean
  panel?: Ref<HTMLElement>
  period?: Period
  phone: boolean
  ranked?: Omit<RankedListProps, 'to'>
  reset: () => void
  resize: (height: Height) => void
  search?: ReactNode
  sharing?: Sharing
  toggle: () => void
  total?: number
}

export function Menu({
  across,
  crashLoad,
  filters,
  folded,
  foldedHeight,
  graphCounts,
  height,
  location,
  measure,
  moving,
  onFilterChange,
  onPeriodChange,
  outside,
  panel,
  period,
  phone,
  ranked,
  reset,
  resize,
  search,
  sharing,
  toggle,
  total,
}: MenuProps) {
  const active = activeFilterCount(filters)
  const filtered = active > 0
  const filterArea = useId()
  const countRef = useRef<HTMLDivElement>(null)
  const filterButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const sheetScroll = useRef<HTMLDivElement>(null)
  const filterAreaRef = useRef<HTMLDivElement>(null)
  const jumpToFilters = useRef(false)
  const controls = <FilterControls filters={filters} onChange={onFilterChange} />
  function showFilters() {
    filterAreaRef.current?.querySelector('button')?.focus({ preventScroll: true })
    filterAreaRef.current?.scrollIntoView({ block: 'start' })
  }
  useLayoutEffect(() => {
    if (height === 0 || !jumpToFilters.current) return
    jumpToFilters.current = false
    showFilters()
  }, [height])
  const listing = !crashLoad && !location && Boolean(ranked?.ranking.places.length)
  /** The filters start below the list, so the first press goes to them and the next folds the sheet. */
  function toggleFilters() {
    if (height === 0) {
      jumpToFilters.current = listing
      resize(0.5)
      return
    }
    const scroll = sheetScroll.current
    const area = filterAreaRef.current
    if (listing && scroll && area) {
      const above = area.getBoundingClientRect().top - scroll.getBoundingClientRect().top
      const left = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop
      // A tall sheet can reach its end before the filters reach the top.
      if (Math.min(above, left) >= 1) {
        showFilters()
        return
      }
    }
    resize(0)
  }
  const shown = crashLoad ? undefined : location ? location.count.total : total
  // The lights can fail with a Location open, and then the details have nothing to show.
  const line = crashLoad
    ? crashLoad.failed
      ? errors.crashes
      : loading.crashes
    : location
      ? location.count.line
      : total === undefined
        ? ''
        : countLine(total, filtered)
  const named = location?.name
  const linesFor = crashLoad ? undefined : location?.linesFor
  const linesFiltered = linesFor && activeFilterCount(linesFor) > 0
  const standout =
    linesFor && !linesFiltered && named?.standout
      ? standoutLine(named.standout, named.municipality)
      : undefined
  const rank =
    linesFor && named && location?.municipalityRank
      ? municipalityRankLine(location.municipalityRank, named.municipality, Boolean(linesFiltered))
      : undefined
  // Announce the count with the lines for the same filters.
  const listFailed = listing && Boolean(ranked?.failed) && (phone ? height !== 0 : !folded)
  const heard =
    crashLoad || !location
      ? line
      : location.failed
        ? `${errors.place_names} ${line}`
        : named && linesFor && sameFilters(linesFor, filters)
          ? heardLine(line, named, rank, standout)
          : undefined
  const announcementKey = named && `${named.location}:${filterKey(filters)}`
  const [announcement, announce] = useState<{ key?: string; text: string }>()
  // The list's failure is heard once, not again with every count.
  const failureHeard = useRef(false)
  /** Clears what was heard, so the same failure is heard again if the retry fails too. */
  const again = (retry: () => void) => () => {
    failureHeard.current = false
    announce(undefined)
    retry()
  }
  const movingWithoutLocation = moving && !location
  useEffect(() => {
    // A Location's count doesn't change as the map moves.
    if (movingWithoutLocation || heard === undefined) return
    const timer = setTimeout(() => {
      const text = listFailed && !failureHeard.current ? `${errors.place_names} ${heard}` : heard
      announce({ key: announcementKey, text })
      failureHeard.current = listFailed
    }, 250)
    return () => clearTimeout(timer)
  }, [announcementKey, heard, listFailed, movingWithoutLocation])
  const digits = shown === undefined ? '' : number.format(shown)
  const start = line.indexOf(digits)
  const toCount = () => countRef.current
  const count = (
    <div className="count" ref={countRef} tabIndex={-1}>
      {crashLoad?.failed ? (
        <Notice retry={again(crashLoad.retry)} to={toCount}>
          {line}
        </Notice>
      ) : shown === undefined ? (
        line
      ) : (
        <>
          {line.slice(0, start)}
          <strong>{digits}</strong>
          <span>{line.slice(start + digits.length)}</span>
        </>
      )}
    </div>
  )
  const share = sharing && shown !== undefined && (!location || location.name) && (
    <Share kind={location ? 'location' : 'site'} make={sharing} phone={phone} />
  )
  const actions = location && (
    <Leaving className="location-actions" to={toCount}>
      {share}
      <Button
        className="street-view"
        render={
          <a
            href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${encodeURIComponent(
              `${location.coordinates.latitude},${location.coordinates.longitude}`,
            )}`}
            rel="noreferrer"
            target="_blank"
          >
            {map.details.street_view}
          </a>
        }
      />
    </Leaving>
  )
  const place = location && (
    <Leaving className="place" to={toCount}>
      {location.failed ? (
        <Notice
          className="place-failed"
          retry={again(location.retry)}
          to={() => closeButton.current}
        >
          {errors.place_names}
        </Notice>
      ) : (
        <>
          <h2>{location.name?.name ?? map.details.loading}</h2>
          {location.name && <p>{location.name.municipality}</p>}
        </>
      )}
      <Button
        aria-label={map.details.close}
        className="close"
        onClick={location.close}
        ref={closeButton}
      >
        <span aria-hidden="true">×</span>
      </Button>
    </Leaving>
  )
  const counts = location ? location.count.graph : filtered ? graphCounts : undefined
  const graph = counts && onPeriodChange && (
    <Leaving to={toCount}>
      <CrashGraph
        counts={counts}
        onPeriodChange={onPeriodChange}
        period={period}
        selectedYears={filters.years}
        years={years}
      />
    </Leaving>
  )
  const hidden = location?.count.hidden
  const details = location ? (
    <>
      {(rank || standout) && (
        <LocationLines>
          {rank && <p>{rank}</p>}
          {standout && <p>{standout}</p>}
        </LocationLines>
      )}
      {filtered && (
        <div className="details">
          <Leaving to={toCount}>
            <Button onClick={reset}>{words.filters.reset}</Button>
          </Leaving>
        </div>
      )}
      {hidden && (
        <div className="details">
          <Leaving to={toCount}>
            <p>
              {hidden.line} <Button onClick={location.showParking}>{hidden.action}</Button>
            </p>
          </Leaving>
        </div>
      )}
      {graph}
      <div className="details">
        <p>
          {map.details.approximate} {map.details.danger}
        </p>
      </div>
    </>
  ) : (
    <>
      {filtered && (
        <div className="details">
          <Leaving to={toCount}>
            {across === undefined ? '' : fill(map.across, { count: number.format(across) })}{' '}
            <Button onClick={reset}>{words.filters.reset}</Button>
          </Leaving>
        </div>
      )}
      <div className="details">
        {!filters.includeParking && <p>{map.parking}</p>}
        {outside && <p>{map.outside}</p>}
      </div>
      {!crashLoad && ranked && <RankedList {...ranked} retry={again(ranked.retry)} to={toCount} />}
      {graph}
    </>
  )
  const live = (
    <span aria-atomic="true" aria-live="polite" className="visually-hidden">
      {announcement?.key === announcementKey && announcement?.text}
    </span>
  )
  if (phone)
    return (
      <>
        <h1 className="visually-hidden">{site.name}</h1>
        {live}
        {search}
        <Drawer
          dismissible={false}
          driver="pointer"
          modal={false}
          onSnapPointChange={(point) => resize(point === 0.5 || point === 0.9 ? point : 0)}
          open
          snapPoint={height || `${foldedHeight}px`}
          snapPoints={[`${foldedHeight}px`, 0.5, 0.9]}
        >
          <DrawerContent className="sheet" initialFocus="none">
            <div className="sheet-body" data-folded={height === 0 || undefined} ref={measure}>
              <DrawerHandle aria-label={map.resize} className="grip" />
              <DrawerTitle className="visually-hidden">{map.sheet}</DrawerTitle>
              <div
                className={share && !location ? 'sheet-first-row with-share' : 'sheet-first-row'}
              >
                {place}
                {count}
                {!location && share}
                <Button
                  aria-controls={filterArea}
                  aria-description={
                    filtered
                      ? fill(words.filters.active, { count: number.format(active) })
                      : undefined
                  }
                  aria-expanded={height !== 0}
                  className="filter-button"
                  onClick={toggleFilters}
                  ref={filterButton}
                >
                  {words.filters.button}
                  {filtered && <strong aria-hidden="true">{number.format(active)}</strong>}
                </Button>
                {actions}
              </div>
              <div className="sheet-scroll" hidden={height === 0} id={filterArea} ref={sheetScroll}>
                {height !== 0 && (
                  <Leaving to={() => filterButton.current}>
                    {details}
                    <div className="filter-area" ref={filterAreaRef}>
                      {controls}
                    </div>
                  </Leaving>
                )}
              </div>
              <Credit phone />
            </div>
          </DrawerContent>
        </Drawer>
      </>
    )
  return (
    <>
      <aside className="panel" data-folded={folded || undefined} ref={panel}>
        <header>
          <h1>{site.name}</h1>
          <Button
            aria-expanded={!folded}
            aria-label={folded ? map.open : map.fold}
            onClick={toggle}
          >
            <span aria-hidden="true">{folded ? '»' : '«'}</span>
          </Button>
        </header>
        {search}
        {!folded && <p>{site.tagline}</p>}
        {place}
        <div className="count-row">
          {count}
          {!folded && !location && share}
        </div>
        {!folded && actions}
        {live}
        {!folded && (
          <>
            {details}
            {controls}
          </>
        )}
      </aside>
      <Credit phone={false} />
    </>
  )
}
