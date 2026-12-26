import { Button } from '@ui-sdk/react/button'
import words from '@words'
import { type ReactNode, useEffect, useRef } from 'react'

import { Leaving } from './leaving'

/** Someone pressed "Try again" and has done nothing since, so a notice that comes back may take
 * focus. After that it would pull them away from what they are doing. */
let waiting = false
const moveOn = () => (waiting = false)

function waitForRetry() {
  waiting = true
  for (const type of ['keydown', 'pointerdown']) {
    addEventListener(type, moveOn, { capture: true, once: true })
  }
}

/**
 * A short message, with a button to try again when there is something to retry. It isn't a live
 * region itself: put it in one already on the page, so a screen reader hears it once.
 */
export function Notice({
  children,
  className,
  retry,
  to,
}: {
  children: ReactNode
  className?: string
  retry?: () => void
  /** Where keyboard focus goes when the notice goes away with it. */
  to?: () => HTMLElement | null | undefined
}) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!button.current) return
    // The retry failed: focus waits where the last notice left it, so bring it back to "Try again".
    const { activeElement, body } = document
    if (!waiting || (activeElement !== body && activeElement !== to?.())) return
    button.current.focus()
    // Later, as React's checks in development mount the notice twice.
    setTimeout(moveOn)
    // Only as the notice appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <Leaving className={className ? `notice ${className}` : 'notice'} to={() => to?.()}>
      {children}
      {retry && (
        <>
          {' '}
          <Button
            onClick={() => {
              if (document.activeElement === button.current) waitForRetry()
              retry()
            }}
            ref={button}
          >
            {words.errors.retry}
          </Button>
        </>
      )}
    </Leaving>
  )
}
