import { Button } from '@ui-sdk/react/button'
import words from '@words'
import type { ReactNode } from 'react'

import { Leaving } from './leaving'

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
  return (
    <Leaving className={className ? `notice ${className}` : 'notice'} to={() => to?.()}>
      {children}
      {retry && (
        <>
          {' '}
          <Button onClick={retry}>{words.errors.retry}</Button>
        </>
      )}
    </Leaving>
  )
}
