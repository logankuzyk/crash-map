/**
 * Loads what one map needs to show its crashes, one try at a time, and shows it once. `fail` hears
 * whether showing had started: then the lights are what failed, and trying again needs a new map.
 */
export function crashLoader<T>(
  get: () => Promise<T>,
  show: (loaded: T) => void,
  fail: (error: unknown, showing: boolean) => void,
) {
  let trying = false
  let shown = false
  let stopped = false
  return {
    load() {
      if (trying || shown || stopped) return
      trying = true
      let showing = false
      get()
        .then((loaded) => {
          if (stopped) return
          showing = shown = true
          show(loaded)
        })
        .catch((error: unknown) => {
          if (!stopped) fail(error, showing)
        })
        .finally(() => (trying = false))
    },
    stop() {
      stopped = true
    },
  }
}
