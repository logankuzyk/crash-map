import './styles/share.css'

import { Button } from '@ui-sdk/react/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover'
import words from '@words'
import { useRef, useState } from 'react'

import type { makeShare } from './share-text'

export type Sharing = () => ReturnType<typeof makeShare>

const { share } = words

export function Share({
  kind,
  make,
  phone,
}: {
  kind: 'location' | 'site' | 'view'
  make: Sharing
  phone: boolean
}) {
  const [shared, setShared] = useState<ReturnType<Sharing>>()
  const [status, setStatus] = useState('')
  const preview = useRef<HTMLParagraphElement>(null)
  const title = share[kind]

  async function phoneMenu(next: ReturnType<Sharing>) {
    try {
      // Some apps drop one field when given both text and a URL.
      await navigator.share({ text: next.text })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setShared(next)
    }
  }

  async function copy(text: string, message: string) {
    try {
      await navigator.clipboard.writeText(text)
      setStatus(message)
    } catch {
      if (preview.current) getSelection()?.selectAllChildren(preview.current)
      setStatus(share.copy_failed)
    }
  }

  return (
    <Popover
      onOpenChange={(open, details) => {
        if (!open) {
          setShared(undefined)
          return
        }
        const next = make()
        setStatus('')
        if (phone && typeof navigator.share === 'function') {
          details.cancel()
          void phoneMenu(next)
        } else {
          setShared(next)
        }
      }}
      open={shared !== undefined}
    >
      <PopoverTrigger aria-label={title} className="share-button">
        <svg aria-hidden="true" height="18" viewBox="0 0 18 18" width="18">
          <path
            d="M9 11.5V1.5M5.2 5 9 1.3 12.8 5M5.5 7.5H3v9h12v-9h-2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
        {!phone && share.button}
      </PopoverTrigger>
      {/* Outside the phone's sheet, which would take a drag on the text as its own. */}
      <PopoverContent
        align="end"
        className="share-card"
        container={document.body}
        side={phone ? 'top' : 'bottom'}
      >
        <PopoverTitle>{title}</PopoverTitle>
        <p className="share-text" ref={preview}>
          {shared?.text}
        </p>
        <div className="share-actions">
          <Button data-main="" onClick={() => shared && void copy(shared.text, share.copied)}>
            {share.copy}
          </Button>
          <Button onClick={() => shared && void copy(shared.link, share.link_copied)}>
            {share.copy_link}
          </Button>
        </div>
        <div className="share-done" role="status">
          {status}
        </div>
      </PopoverContent>
    </Popover>
  )
}
