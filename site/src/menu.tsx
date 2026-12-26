import { firstYear, lastYear, years } from '@data/edition.json'
import { Button } from '@ui-sdk/react/button'
import { Drawer, DrawerContent, DrawerHandle, DrawerTitle } from '@ui-sdk/react/drawer'
import words from '@words'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'

import type { countByMonth } from './count'
import { CrashGraph, type Period } from './crash-graph'
import { FilterControls } from './filter-controls'
import { activeFilterCount, type FilterState } from './filters'
import { Leaving } from './leaving'
import { linked } from './linked'
import { heardLine, type LocationCount } from './location-details'
import { Notice } from './notice'
import type { PlaceName } from './use-search'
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

export const panelWidth = 360
export const cardEdge = 316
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

/** A chosen Location, shown in the count's place. */
export interface ChosenLocation {
  close: () => void
  count: LocationCount
  /** The names file didn't load. */
  failed: boolean
  /** Undefined while the names file loads. */
  name?: PlaceName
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
  period?: Period
  phone: boolean
  reset: () => void
  resize: (height: Height) => void
  search?: ReactNode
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
  period,
  phone,
  reset,
  resize,
  search,
  toggle,
  total,
}: MenuProps) {
  const active = activeFilterCount(filters)
  const filtered = active > 0
  const filterArea = useId()
  const countRef = useRef<HTMLDivElement>(null)
  const filterButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const controls = <FilterControls filters={filters} onChange={onFilterChange} />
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
  // A Location waits for its name, so its count is heard once.
  const heard =
    crashLoad || !location
      ? line
      : location.failed
        ? `${errors.place_names} ${line}`
        : location.name && heardLine(line, location.name)
  const [announcement, announce] = useState('')
  /** Clears what was heard, so the same failure is heard again if the retry fails too. */
  const again = (retry: () => void) => () => {
    announce('')
    retry()
  }
  useEffect(() => {
    // A Location's count doesn't change as the map moves.
    if ((moving && !location) || heard === undefined) return
    const timer = setTimeout(() => announce(heard), 250)
    return () => clearTimeout(timer)
  }, [heard, location, moving])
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
      {graph}
      <div className="details">
        {!filters.includeParking && <p>{map.parking}</p>}
        {outside && <p>{map.outside}</p>}
      </div>
    </>
  )
  const live = (
    <span aria-atomic="true" aria-live="polite" className="visually-hidden">
      {announcement}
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
              <div className="sheet-first-row">
                {place}
                {count}
                <Button
                  aria-controls={filterArea}
                  aria-description={
                    filtered
                      ? fill(words.filters.active, { count: number.format(active) })
                      : undefined
                  }
                  aria-expanded={height !== 0}
                  className="filter-button"
                  onClick={() => resize(height === 0 ? 0.5 : 0)}
                  ref={filterButton}
                >
                  {words.filters.button}
                  {filtered && <strong aria-hidden="true">{number.format(active)}</strong>}
                </Button>
              </div>
              <div className="sheet-scroll" hidden={height === 0} id={filterArea}>
                {height !== 0 && (
                  <Leaving to={() => filterButton.current}>
                    {details}
                    {controls}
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
      <aside
        className="panel"
        data-folded={folded || undefined}
        style={{ width: folded ? cardEdge - 16 : panelWidth }}
      >
        <header>
          <div>
            <h1>{site.name}</h1>
            {!folded && <p>{site.tagline}</p>}
          </div>
          <Button
            aria-expanded={!folded}
            aria-label={folded ? map.open : map.fold}
            onClick={toggle}
          >
            <span aria-hidden="true">{folded ? '»' : '«'}</span>
          </Button>
        </header>
        {search}
        {place}
        {count}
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
