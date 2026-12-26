// Keeps the page's address on the view shown. It replaces the current entry in the browser's
// history, so Back still leaves the page. links.ts says what the address holds.
import { useEffect, useEffectEvent, useRef } from 'react'

import type { Crashes } from './crashes'
import type { FilterState } from './filters'
import { readView, type View, writeView } from './links'
import type { CrashMap } from './map/crash-map'

/** How long the view must stay the same before the address follows, in milliseconds. Safari
 * refuses more than 100 replacements in 30 seconds. */
export const SETTLE = 500

/** What the address asks for, or undefined when that is the Default view. */
export function readAddress(years: readonly number[]): View | undefined {
  // The page is also rendered at build time.
  if (typeof window === 'undefined') return
  const view = readView(window.location.search, years)
  return writeView(view) ? view : undefined
}

export function followAddress(query: () => string) {
  let timer: ReturnType<typeof setTimeout> | undefined
  function write() {
    timer = undefined
    const { href, pathname } = window.location
    const url = new URL(pathname + query(), href)
    if (url.href !== href) history.replaceState(history.state, '', url.href)
  }
  function stop() {
    clearTimeout(timer)
    timer = undefined
  }
  return {
    /** Writes what is still waiting, before the page is left. */
    flush() {
      if (timer === undefined) return
      stop()
      write()
    },
    soon() {
      stop()
      timer = setTimeout(write, SETTLE)
    },
    stop,
  }
}

/** `shown` is undefined until there are crashes on the map, and the address waits for that. */
export function useAddress(
  shown: { crashes: Crashes; map: CrashMap } | undefined,
  filters: FilterState,
  location: number | undefined,
  /** What the menu covers, which moves the middle that a link holds. */
  covered: object,
) {
  const query = useEffectEvent(() => {
    const { crashes, map } = shown!
    return writeView({
      ...map.linkView(location !== undefined),
      filters,
      location:
        location === undefined
          ? undefined
          : {
              latitude: crashes.latitudes[location]! / 1e6,
              longitude: crashes.longitudes[location]! / 1e6,
            },
    })
  })
  const follower = useRef<ReturnType<typeof followAddress>>(undefined)
  useEffect(() => {
    if (!shown) return
    const address = followAddress(() => query())
    follower.current = address
    const { map } = shown.map
    map.on('moveend', address.soon)
    // Only an edited #fragment gets here, as an edited query loads the page again. The map stays,
    // and its view goes back in the address.
    addEventListener('hashchange', address.soon)
    addEventListener('popstate', address.soon)
    addEventListener('pagehide', address.flush)
    // Write early only before a link is followed, or a shortcut such as reload. On every click or
    // key, a held arrow key would write often enough for Safari to refuse.
    const onClick = ({ target }: MouseEvent) => {
      if (target instanceof Element && target.closest('a[href]')) address.flush()
    }
    const onKey = ({ ctrlKey, key, metaKey }: KeyboardEvent) => {
      if (ctrlKey || metaKey || key === 'F5') address.flush()
    }
    document.addEventListener('click', onClick, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      address.stop()
      follower.current = undefined
      map.off('moveend', address.soon)
      removeEventListener('hashchange', address.soon)
      removeEventListener('popstate', address.soon)
      removeEventListener('pagehide', address.flush)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [shown])
  useEffect(() => follower.current?.soon(), [shown, filters, location, covered])
}
