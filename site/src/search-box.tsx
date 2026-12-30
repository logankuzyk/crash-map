import './styles/search.css'

import { highlightsNote } from '@data/edition.json'
import {
  Combobox,
  ComboboxClear,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@ui-sdk/react/combobox'
import words from '@words'
import { useEffect, useRef, useState } from 'react'

import { type SearchRow, suggestions } from './search-results'
import type { Search } from './use-search'
import { fill } from './words-shape'

const { errors, search } = words
const prompts = [search.prompt, ...suggestions.map((row) => row.label)]
const retry: SearchRow = { label: errors.retry, line: '', value: 'retry' }

function Prompt() {
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let i = 0
    const timer = setInterval(() => {
      setStep(++i)
      if (i === 2 * prompts.length) clearInterval(timer)
    }, 3200)
    return () => clearInterval(timer)
  }, [])
  return (
    <span aria-hidden="true" className="search-prompt" key={step}>
      {prompts[step % prompts.length]}
    </span>
  )
}

interface SearchProps {
  /** What the box says while its search still holds. */
  chosen?: string
  onChoose: (text: string, row?: SearchRow) => void
  phone: boolean
  /** Shared with the Location details, which take their names from it. */
  search: Search
}

export function SearchBox({ chosen, onChoose, phone, search: places }: SearchProps) {
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string>()
  const query = draft ?? chosen ?? ''
  const { failed, find, results, retry: tryAgain, used, waiting } = places
  const empty = !query.trim()
  const loading = !empty && !failed && waiting
  const rows = empty ? suggestions : failed ? [retry] : (results?.rows ?? [])
  const note = empty
    ? undefined
    : failed
      ? errors.place_names
      : results
        ? results.note
        : search.loading

  function choose(value: string | null) {
    const row = rows.find((row) => row.value === value)
    if (!row) return
    if (row === retry) {
      tryAgain()
      return
    }
    setDraft(undefined)
    const plainAlternative = !row.filters && results?.rows[0]?.filters
    onChoose(empty || plainAlternative ? row.label : query.trim(), row)
    if (phone) input.current?.blur()
  }

  return (
    <div className="search-box">
      <Combobox
        announcement={(change) => {
          if (change.type !== 'results') return null
          if (loading) return results ? null : search.loading
          const count = change.count
          return [note, count === 1 ? search.result : count && fill(search.results, { count })]
            .filter(Boolean)
            .join(' ')
        }}
        autoHighlight
        filter={false}
        items={rows}
        onOpenChange={(next, details) => {
          if (details.reason === 'item-press' && !empty && (failed || waiting))
            return details.cancel()
          setOpen(next)
          if (!next) {
            const event = details.event
            const target = event instanceof FocusEvent ? event.relatedTarget : event?.target
            if (!(target instanceof Element && target.closest('.theme-control'))) {
              setDraft(undefined)
            }
            find('')
          } else if (details.reason !== 'input-change') find(query)
        }}
        onQueryChange={(text, details) => {
          if (details.reason === 'clear-press') {
            if (chosen) onChoose('')
            setDraft('')
            find('')
          } else if (
            details.reason === 'input-change' ||
            (details.reason === 'imperative' && details.source === 'agent')
          ) {
            setDraft(text)
            if (!details.composing) find(text)
          } else {
            // The SDK offers the option's label on selection. Keep the editable search instead.
            details.cancel()
          }
        }}
        onValueChange={(value, details) => {
          if (loading) return details.cancel()
          if (value === retry.value) details.cancel()
          choose(value)
        }}
        open={open}
        query={query}
        status={loading ? 'loading' : 'idle'}
        // Nothing stays selected, so choosing the same result again goes back to it.
        value={null}
      >
        <ComboboxInput
          aria-label={search.prompt}
          autoComplete="off"
          className="search"
          onFocus={() => {
            find(query)
            setOpen(true)
          }}
          placeholder={used ? search.prompt : undefined}
          ref={input}
          spellCheck={false}
        />
        <ComboboxClear aria-label={search.clear} tabIndex={0}>
          ×
        </ComboboxClear>
        <ComboboxContent className="search-results">
          {empty && <p className="search-heading">{search.suggestions}</p>}
          {note && <p>{note}</p>}
          <ComboboxList>
            {rows.map(({ label, line, value }) => (
              <ComboboxItem
                data-typed={value === 'typed' || undefined}
                key={value}
                label={label}
                value={value}
              >
                {label}
                {line && <small>{line}</small>}
              </ComboboxItem>
            ))}
          </ComboboxList>
          {empty && <p className="search-note">{highlightsNote}</p>}
        </ComboboxContent>
      </Combobox>
      {!used && !query && <Prompt />}
    </div>
  )
}
