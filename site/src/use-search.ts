import namesUrl from '@data/names.json.gz?url'
import { useEffect, useRef, useState } from 'react'

import type { Crashes } from './crashes'
import { sameFilters } from './filters'
import type { CrashMap } from './map/crash-map'
import type { Results } from './search-results'
import type { LocationReply, LocationRequest, PlaceName, Query, Reply } from './search-worker'

export type { PlaceName }

interface Callbacks {
  fail: () => void
  name: (name: LocationReply) => void
  rank: (names: PlaceName[]) => void
  show: (results: Results) => void
}

// The worker holds the names file for search and for Location names, so it loads once.
// Keep at most one more search waiting while the index builds or a slower query finishes.
function start(crashes: Crashes, view: () => Query['view'], { fail, name, rank, show }: Callbacks) {
  const worker = new Worker(new URL('./search-worker.ts', import.meta.url), { type: 'module' })
  let pending: Query | undefined
  let wanted: LocationRequest | undefined
  let ranked: number[] | undefined
  let loaded = false
  let ready = false
  let id = 0
  function send() {
    if (loaded && wanted !== undefined) {
      worker.postMessage(wanted)
      wanted = undefined
    }
    if (loaded && ranked) {
      worker.postMessage({ ranked })
      ranked = undefined
    }
    if (!ready || !pending) return
    ready = false
    worker.postMessage(pending)
    pending = undefined
  }
  worker.onerror = fail
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    if (data === 'failed') return fail()
    if (typeof data === 'object' && 'location' in data) return name(data)
    if (typeof data === 'object' && 'ranked' in data) return rank(data.ranked)
    if (data === 'ready') loaded = true
    else if (data.id === id) show(data.results)
    ready = true
    send()
  }
  worker.postMessage({ crashes, url: new URL(namesUrl, location.href).href })
  return {
    close: () => worker.terminate(),
    find(text: string) {
      id++
      pending = text.trim() ? { id, text, view: view() } : undefined
      send()
    },
    name(request: LocationRequest) {
      wanted = request
      send()
    },
    rank(locations: number[]) {
      ranked = locations
      send()
    },
  }
}

/** Search, and the names and ranks of Locations, from the names file. It loads on first use: the list needs it as soon as it shows. */
export function useSearch(crashes?: Crashes, crashMap?: CrashMap) {
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [results, show] = useState<Results>()
  const [named, setNamed] = useState<LocationReply>()
  const [ranked, setRanked] = useState<ReadonlyMap<number, PlaceName>>(() => new Map())
  const [used, setUsed] = useState(false)
  const current = useRef<ReturnType<typeof start>>(undefined)
  const latest = useRef('')
  const wanted = useRef<LocationRequest>(undefined)
  const rankedLocations = useRef<number[]>(undefined)
  // A map opened again after losing its graphics memory keeps the crashes, and so this worker.
  const map = useRef(crashMap)
  useEffect(() => {
    map.current = crashMap
  }, [crashMap])
  useEffect(() => {
    if (!attempt || !crashes) return
    const search = start(crashes, () => map.current?.searchBounds(), {
      fail: () => setFailed(true),
      name: setNamed,
      rank: (names) => setRanked(new Map(names.map((name) => [name.location, name]))),
      show: (results) => {
        show(results)
        setWaiting(false)
      },
    })
    current.current = search
    if (wanted.current !== undefined) search.name(wanted.current)
    if (rankedLocations.current) search.rank(rankedLocations.current)
    search.find(latest.current)
    return () => {
      search.close()
      current.current = undefined
    }
  }, [attempt, crashes])
  return {
    failed,
    find(text: string) {
      latest.current = text
      setWaiting(!!text.trim())
      if (!text.trim()) show(undefined)
      setUsed(true)
      if (!attempt) setAttempt(1)
      current.current?.find(text)
    },
    /** Asks for a Location's details, which arrive in `named`. */
    name(request: LocationRequest) {
      const previous = wanted.current
      if (previous?.location === request.location && sameFilters(previous.filters, request.filters))
        return
      wanted.current = request
      if (!attempt) setAttempt(1)
      current.current?.name(request)
    },
    named,
    rank(locations: number[]) {
      const previous = rankedLocations.current
      if (previous?.length === locations.length && locations.every((id, i) => id === previous[i]))
        return
      rankedLocations.current = locations
      if (!attempt) setAttempt(1)
      current.current?.rank(locations)
    },
    ranked,
    results,
    retry() {
      setFailed(false)
      setAttempt(attempt + 1)
    },
    used,
    waiting,
  }
}

export type Search = ReturnType<typeof useSearch>
