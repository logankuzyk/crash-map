import namesUrl from '@data/names.json.gz?url'
import { useEffect, useRef, useState } from 'react'

import type { Crashes } from './crashes'
import type { CrashMap } from './map/crash-map'
import type { Results } from './search-results'
import type { Query, Reply } from './search-worker'

export interface SearchData {
  crashes: Crashes
  map: CrashMap
}

// Keep at most one more search waiting while the index builds or a slower query finishes.
function start(data: SearchData, show: (results: Results) => void, fail: () => void) {
  const worker = new Worker(new URL('./search-worker.ts', import.meta.url), { type: 'module' })
  let pending: Query | undefined
  let ready = false
  let id = 0
  function send() {
    if (!ready || !pending) return
    ready = false
    worker.postMessage(pending)
    pending = undefined
  }
  worker.onerror = fail
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    if (data === 'failed') return fail()
    if (data !== 'ready' && data.id === id) show(data.results)
    ready = true
    send()
  }
  worker.postMessage({ crashes: data.crashes, url: new URL(namesUrl, location.href).href })
  return {
    close: () => worker.terminate(),
    find(text: string) {
      id++
      pending = text.trim() ? { id, text, view: data.map.searchBounds() } : undefined
      send()
    },
  }
}

export function useSearch(data?: SearchData) {
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [results, show] = useState<Results>()
  const current = useRef<ReturnType<typeof start>>(undefined)
  const latest = useRef('')
  useEffect(() => {
    if (!attempt || !data) return
    const search = start(
      data,
      (results) => {
        show(results)
        setWaiting(false)
      },
      () => setFailed(true),
    )
    current.current = search
    search.find(latest.current)
    return () => {
      search.close()
      current.current = undefined
    }
  }, [attempt, data])
  return {
    failed,
    find(text: string) {
      latest.current = text
      setWaiting(!!text.trim())
      if (!text.trim()) show(undefined)
      if (!attempt) setAttempt(1)
      current.current?.find(text)
    },
    results,
    retry() {
      setFailed(false)
      setAttempt(attempt + 1)
    },
    used: attempt > 0,
    waiting,
  }
}
