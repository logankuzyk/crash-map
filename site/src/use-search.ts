import namesUrl from '@data/names.json.gz?url'
import { useEffect, useRef, useState } from 'react'

import type { Crashes } from './crashes'
import type { CrashMap } from './map/crash-map'
import type { Results } from './search-results'
import type { PlaceName, Query, Reply } from './search-worker'

export type { PlaceName }

interface Callbacks {
  fail: () => void
  name: (name: PlaceName) => void
  show: (results: Results) => void
}

// The worker holds the names file for search and for Location names, so it loads once.
// Keep at most one more search waiting while the index builds or a slower query finishes.
function start(crashes: Crashes, view: () => Query['view'], { fail, name, show }: Callbacks) {
  const worker = new Worker(new URL('./search-worker.ts', import.meta.url), { type: 'module' })
  let pending: Query | undefined
  let wanted: number | undefined
  let loaded = false
  let ready = false
  let id = 0
  function send() {
    if (loaded && wanted !== undefined) {
      worker.postMessage({ location: wanted })
      wanted = undefined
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
    name(location: number) {
      wanted = location
      send()
    },
  }
}

/** Search, and the names of Locations, from the names file. It loads on first use of either. */
export function useSearch(crashes?: Crashes, crashMap?: CrashMap) {
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [results, show] = useState<Results>()
  const [named, setNamed] = useState<PlaceName>()
  const [used, setUsed] = useState(false)
  const current = useRef<ReturnType<typeof start>>(undefined)
  const latest = useRef('')
  const wanted = useRef<number>(undefined)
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
      show: (results) => {
        show(results)
        setWaiting(false)
      },
    })
    current.current = search
    search.find(latest.current)
    if (wanted.current !== undefined) search.name(wanted.current)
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
    /** Asks for a Location's name, which arrives in `named`. */
    name(location: number) {
      wanted.current = location
      if (named?.location === location) return
      if (!attempt) setAttempt(1)
      current.current?.name(location)
    },
    named,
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
