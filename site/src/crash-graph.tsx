import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import words from '@words'
import {
  type KeyboardEvent,
  type PointerEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import type { countByMonth } from './count'
import { fill } from './words-shape'

export type Period = 'months' | 'years'

const graph = words.map.graph
const number = new Intl.NumberFormat('en-CA')
const month = new Intl.DateTimeFormat('en-CA', { month: 'short', timeZone: 'UTC', year: 'numeric' })
const MONTH_THRESHOLD = 300

function scale(max: number) {
  const step = 10 ** Math.floor(Math.log10(max))
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10]
    .map((factor) => factor * step)
    .find((top) => top >= max && Number.isInteger(top))!
}

interface CrashGraphProps {
  counts: ReturnType<typeof countByMonth>
  onPeriodChange: (period: Period) => void
  period?: Period
  selectedYears: readonly number[]
  years: readonly number[]
}

export function CrashGraph({
  counts,
  onPeriodChange,
  period,
  selectedYears,
  years,
}: CrashGraphProps) {
  const by =
    period ??
    (counts.byYear.reduce((sum, value) => sum + value, 0) >= MONTH_THRESHOLD ? 'months' : 'years')
  const title = useId()
  return (
    <figure aria-labelledby={title} className="crash-graph">
      <span className="visually-hidden" id={title}>
        {graph.title}
      </span>
      <Bars counts={counts} monthly={by === 'months'} selectedYears={selectedYears} years={years}>
        <SegmentedControl
          aria-label={graph.period}
          className="graph-period"
          onValueChange={(value) => {
            if (value === 'months' || value === 'years') onPeriodChange(value)
          }}
          value={by}
        >
          <SegmentedControlItem value="months">{graph.months}</SegmentedControlItem>
          <SegmentedControlItem value="years">{graph.years}</SegmentedControlItem>
        </SegmentedControl>
      </Bars>
      {years.includes(2021) && <p className="graph-note">{graph.pandemic}</p>}
    </figure>
  )
}

function Bars({
  children,
  counts,
  monthly,
  selectedYears,
  years,
}: Omit<CrashGraphProps, 'onPeriodChange' | 'period'> & {
  children: React.ReactNode
  monthly: boolean
}) {
  const names = useMemo(
    () =>
      monthly
        ? years.flatMap((year) =>
            Array.from({ length: 12 }, (_, i) => month.format(new Date(Date.UTC(year, i, 1)))),
          )
        : years.map(String),
    [monthly, years],
  )
  const values = monthly ? counts.byMonth.flatMap((months) => [...months]) : [...counts.byYear]
  const max = Math.max(1, ...values)
  const top = monthly ? scale(max) : max
  const off = (year: number) => selectedYears.length > 0 && !selectedYears.includes(year)
  const [pointed, point] = useState<number>()
  const [focused, focus] = useState<number>()
  const [tabStop, setTabStop] = useState(0)
  const [picked, setPicked] = useState<number>()
  // A year's bar and a month's are different bars, so a switch keeps only the keyboard's place.
  const [shown, show] = useState(monthly)
  if (shown !== monthly) {
    const moved = (index: number) => (monthly ? index * 12 : Math.floor(index / 12))
    show(monthly)
    point(undefined)
    setPicked(undefined)
    setTabStop(moved(tabStop))
    if (focused !== undefined) focus(moved(focused))
  }
  const selected = pointed ?? focused ?? picked
  const active = selected !== undefined && selected < values.length ? selected : undefined
  const bars = useRef<HTMLOListElement>(null)
  useLayoutEffect(() => {
    // The focused bar went with the old ones.
    if (focused !== undefined && !bars.current!.contains(document.activeElement)) {
      bars.current!.querySelectorAll('button')[focused]?.focus()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only a switch replaces the bars.
  }, [monthly])
  const text = (index: number) =>
    fill(graph.value, {
      count: number.format(values[index]!),
      period: names[index]!,
    })
  const pointerIndex = (event: PointerEvent<HTMLOListElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const index = Math.floor(((event.clientX - left) / width) * values.length)
    return Math.max(0, Math.min(values.length - 1, index))
  }
  const navigate = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      End: values.length - 1,
      Home: 0,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    bars.current
      ?.querySelectorAll('button')
      [Math.max(0, Math.min(values.length - 1, next))]?.focus()
  }

  return (
    <>
      <div className="graph-heading">
        <span aria-hidden="true">{active === undefined ? graph.title : text(active)}</span>
        {children}
      </div>
      <div className="graph-plot" data-monthly={monthly || undefined}>
        {monthly && (
          <span aria-hidden="true" className="graph-max">
            {number.format(top)}
          </span>
        )}
        {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops the list role with list-style: none. */}
        <ol
          aria-label={graph.title}
          className="graph-bars"
          data-drawer-no-drag=""
          onPointerCancel={() => point(undefined)}
          onPointerDown={(event) => {
            if (event.pointerType !== 'mouse')
              event.currentTarget.setPointerCapture(event.pointerId)
            point(pointerIndex(event))
          }}
          onPointerLeave={() => point(undefined)}
          onPointerMove={(event) => point(pointerIndex(event))}
          onPointerUp={(event) => {
            if (event.pointerType !== 'mouse') setPicked(pointerIndex(event))
          }}
          ref={bars}
          role="list"
        >
          {values.map((value, index) => {
            const year = years[monthly ? Math.floor(index / 12) : index]!
            const dimmed = off(year)
            return (
              <li
                data-active={index === active || undefined}
                data-off={dimmed || undefined}
                key={names[index]}
              >
                <button
                  aria-label={dimmed ? fill(graph.excluded, { value: text(index) }) : text(index)}
                  onBlur={() => focus(undefined)}
                  onClick={() => setPicked(index)}
                  onFocus={() => {
                    point(undefined)
                    focus(index)
                    setTabStop(index)
                  }}
                  onKeyDown={(event) => navigate(event, index)}
                  tabIndex={index === Math.min(tabStop, values.length - 1) ? 0 : -1}
                  type="button"
                >
                  <span
                    aria-hidden="true"
                    className="graph-bar"
                    style={{
                      animationDelay: `${(index / values.length) * 550}ms`,
                      height: `${(value / top) * 100}%`,
                    }}
                  >
                    {!monthly && <span className="graph-value">{number.format(value)}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      </div>
      <div aria-hidden="true" className="graph-years">
        {years.map((year) => (
          <span data-off={off(year) || undefined} key={year}>
            {year}
          </span>
        ))}
      </div>
    </>
  )
}
