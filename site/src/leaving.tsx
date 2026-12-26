import { type ReactNode, useEffectEvent, useLayoutEffect, useRef } from 'react'

/** Hands keyboard focus to `to` when `children` go away with it, instead of losing it. */
export function Leaving({
  children,
  className,
  to,
}: {
  children: ReactNode
  className?: string
  to: () => HTMLElement | null | undefined
}) {
  const box = useRef<HTMLDivElement>(null)
  const next = useEffectEvent(to)
  useLayoutEffect(() => {
    const element = box.current!
    return () => {
      if (element.contains(document.activeElement)) next()?.focus()
    }
  }, [])
  return (
    <div className={className} ref={box}>
      {children}
    </div>
  )
}
