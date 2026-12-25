import { firstYear, lastYear } from '@data/edition.json'
import { Button } from '@ui-sdk/react/button'
import { Drawer, DrawerContent, DrawerHandle, DrawerTitle } from '@ui-sdk/react/drawer'
import words from '@words'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { DEFAULT_FILTERS, type FilterState, sameFilters } from './filters'
import { linked } from './linked'
import { fill } from './words-shape'

const { map, site } = words
const number = new Intl.NumberFormat('en-CA')

export function useFoldedHeight(phone: boolean) {
  const measure = useRef<HTMLDivElement>(null)
  const [pixels, setPixels] = useState(104)
  useLayoutEffect(() => {
    if (!phone) return
    const size = measure.current!
    const observer = new ResizeObserver(() => setPixels(size.offsetHeight))
    observer.observe(size)
    return () => observer.disconnect()
  }, [phone])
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

interface MenuProps {
  across?: number
  filters: FilterState
  folded: boolean
  foldedHeight: number
  height: Height
  moving: boolean
  outside: boolean
  phone: boolean
  reset: () => void
  resize: (height: Height) => void
  toggle: () => void
  total?: number
}

export function Menu({
  across,
  filters,
  folded,
  foldedHeight,
  height,
  moving,
  outside,
  phone,
  reset,
  resize,
  toggle,
  total,
}: MenuProps) {
  const filtered = !sameFilters(filters, DEFAULT_FILTERS)
  const line = total === undefined ? '' : countLine(total, filtered)
  const [announcement, announce] = useState('')
  useEffect(() => {
    if (moving) return
    const timer = setTimeout(() => announce(line), 250)
    return () => clearTimeout(timer)
  }, [line, moving])
  const digits = total === undefined ? '' : number.format(total)
  const start = line.indexOf(digits)
  const count = (
    <p className="count">
      {line && (
        <>
          {line.slice(0, start)}
          <strong>{digits}</strong>
          {line.slice(start + digits.length)}
        </>
      )}
    </p>
  )
  const details = (
    <div className="details">
      {filtered && across !== undefined && (
        <div>
          {fill(map.across, { count: number.format(across) })}{' '}
          <Button onClick={reset}>{words.filters.reset}</Button>
        </div>
      )}
      {!filters.includeParking && <p>{map.parking}</p>}
      {outside && <p>{map.outside}</p>}
    </div>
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
        <Drawer
          dismissible={false}
          driver="pointer"
          expandOnScroll={height === 0}
          modal={false}
          onSnapPointChange={(point) => resize(point === 0.5 || point === 0.9 ? point : 0)}
          open
          snapPoint={height || `${foldedHeight}px`}
          snapPoints={[`${foldedHeight}px`, 0.5, 0.9]}
        >
          <DrawerContent className="sheet" initialFocus="none">
            <div className="sheet-body">
              <DrawerHandle aria-label={map.resize} className="grip" />
              <DrawerTitle className="visually-hidden">{map.sheet}</DrawerTitle>
              <div className="sheet-scroll">
                {count}
                {height !== 0 && details}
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
        {count}
        {live}
        {!folded && details}
      </aside>
      <Credit phone={false} />
    </>
  )
}
