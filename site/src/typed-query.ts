import { CRASH_TYPES, type FilterState, INVOLVED, TIMES } from './filters'
import type { SearchIndex } from './search-index'
import { nameWords, streetWords } from './search-words'

const VOCABULARY = {
  involved: {
    animal: 'animal|animals|wildlife|deer|moose|elk|bear',
    cyclist: 'cyclist|cyclists|cycling|bike|bikes|bicycle|bicycles|biking',
    'heavy-vehicle': 'heavy vehicle|heavy vehicles|semi|semis|semi truck|semi trucks|truck|trucks',
    motorcycle: 'motorcycle|motorcycles|motorcyclist|motorcyclists|motorbike|motorbikes',
    pedestrian: 'pedestrian|pedestrians|walking|on foot',
  },
  times: {
    afternoon: 'afternoon|afternoons',
    evening: 'evening|evenings',
    morning: 'morning|mornings',
    overnight: 'overnight',
  },
  types: {
    'head-on': 'head on',
    other: 'other crash type',
    'rear-end': 'rear end|rear ends|rear ended|rearend',
    'side-impact': 'side impact|side impacts|t bone|t boned',
    sideswipe: 'sideswipe|sideswipes|side swipe|sideswiped',
    'single-vehicle': 'single vehicle|single car|one vehicle|one car',
    unclear: 'unclear|undetermined',
  },
} satisfies {
  [Group in 'involved' | 'times' | 'types']: Record<FilterState[Group][number], string>
}

const CASUALTY =
  'injury or death only|injury or death|injuries or deaths|injury|injuries|injured|death|deaths|fatal|fatalities|deadly|killed|casualty|casualties|hurt'
const PARKING =
  'include parking|including parking|parking crash|parking crashes|parking lot|parking lots|parked vehicle|parked vehicles|parked car|parked cars'
const PROVINCE = 'bc|b c|british columbia|province|the province'

type Group = 'casualtyOnly' | 'includeParking' | 'province' | keyof typeof VOCABULARY
const phrases = new Map<string, { group: Group; id: string }>()
for (const [group, choices] of Object.entries(VOCABULARY)) {
  for (const [id, spellings] of Object.entries(choices)) {
    for (const phrase of spellings.split('|')) phrases.set(phrase, { group: group as Group, id })
  }
}
for (const [group, spellings] of [
  ['casualtyOnly', CASUALTY],
  ['includeParking', PARKING],
  ['province', PROVINCE],
] as const) {
  for (const phrase of spellings.split('|')) phrases.set(phrase, { group, id: group })
}
const longestPhrase = Math.max(...[...phrases.keys()].map((phrase) => phrase.split(' ').length))
const negative = new Set(
  'no not without except excluding exclude excludes excluded never dont doesnt isnt arent wasnt werent'.split(
    ' ',
  ),
)
const crashWords = new Set('crash crashes accident accidents collision collisions'.split(' '))
const filler = new Set(
  'a an the in at on near of and or to from between during by with involving involve involves that where when happened happen happens show me only all are is were was location locations place places intersection intersections'.split(
    ' ',
  ),
)

interface Token {
  end: number
  raw: string
  start: number
  word: string
}

function tokensIn(text: string): Token[] {
  return [...text.matchAll(/[\p{L}\d][\p{L}\p{M}\d'’ʼʻ]*/gu)].map((match) => ({
    end: match.index + match[0].length,
    raw: match[0],
    start: match.index,
    word: nameWords(match[0])[0]!,
  }))
}

export function createQueryReader(index: SearchIndex, years: readonly number[]) {
  const municipalities = new Set(index.municipalityWords.map((name) => name.join(' ')))
  const streets = new Set(
    index.streetNames.flatMap((names) => names.flatMap((name) => (name ? [name.join(' ')] : []))),
  )
  let longestName = 0
  for (const name of streets) longestName = Math.max(longestName, name.split(' ').length + 3)
  for (const name of index.municipalityWords) longestName = Math.max(longestName, name.length)

  return (text: string) => {
    const tokens = tokensIn(text)
    const words = tokens.map(({ word }) => word)
    const place = new Set<number>()
    const remaining = new Set<number>()
    const ignored = new Set<number>()
    const excluded: string[] = []

    // Reserve complete names before reading filters. A civic number belongs to its street.
    for (let i = 0; i < words.length; i++) {
      for (let end = Math.min(i + longestName, words.length); end > i; end--) {
        const span = words.slice(i, end)
        const street = streets.has(streetWords(span).join(' '))
        if (!street && !municipalities.has(span.join(' '))) continue
        // A bare filter word needs a street type or other name words to be read as a street.
        if (street && span.length === 1 && phrases.has(span[0]!) && !municipalities.has(span[0]!))
          continue
        if (street && i > 0 && /^\d+[a-z]?$/i.test(tokens[i - 1]!.raw)) place.add(i - 1)
        for (; i < end; i++) place.add(i)
        i--
        break
      }
    }

    const choices = new Set<string>()
    const selectedYears = new Set<number>()
    const selectedTimes = new Set<string>()
    let hasCrashWords = false
    let most = false
    for (let i = 0; i < tokens.length; i++) {
      if (place.has(i)) {
        remaining.add(i)
        continue
      }
      const tail = text.slice(tokens[i]!.start)
      const hours = readHours(tail)
      const range = YEAR_RANGE.exec(tail)
      const length = hours?.length ?? range?.[0].length
      let end = i
      if (length) {
        const boundary = tokens[i]!.start + length
        while (tokens[end] && tokens[end]!.start < boundary) end++
      }
      if (end > i && !hasPlace(i, end, place)) {
        if (hours) {
          // Use the next occurrence of each block after the start, including across midnight.
          for (const [i, time] of TIMES.entries()) {
            const block = i * 360
            const start = hours.from < block + 360 ? block : block + 1440
            if (start < hours.to && hours.from < hours.to) selectedTimes.add(time.id)
          }
        } else if (range) {
          const from = Number(range[1])
          const to = Number(range[2])
          if (years.includes(from) && years.includes(to) && from <= to) {
            for (const year of years) if (year >= from && year <= to) selectedYears.add(year)
          } else {
            ignored.add(i)
            ignored.add(end - 1)
          }
        }
        i = end - 1
        continue
      }

      let found = false
      for (let end = Math.min(i + longestPhrase, words.length); end > i; end--) {
        if (hasPlace(i, end, place)) continue
        const phrase = phrases.get(words.slice(i, end).join(' '))
        if (!phrase) continue
        if (phrase.group === 'times') selectedTimes.add(phrase.id)
        else choices.add(phrase.id)
        i = end - 1
        found = true
        break
      }
      if (found) continue

      const { raw, word } = tokens[i]!
      if (negative.has(word)) excluded.push(raw)
      else if (word === 'most') most = true
      else if (crashWords.has(word)) hasCrashWords = true
      else if (/^\d{4}$/.test(raw)) {
        const year = Number(raw)
        if (years.includes(year)) selectedYears.add(year)
        else ignored.add(i)
      } else if (
        i === tokens.length - 1 &&
        place.has(i - 1) &&
        /^\d{1,3}$/.test(raw) &&
        years.some((year) => String(year).startsWith(raw))
      ) {
        // Keep the existing destination while its trailing year is being typed.
        ignored.add(i)
      } else if (!filler.has(word)) remaining.add(i)
    }

    const filters: FilterState = {
      casualtyOnly: choices.has('casualtyOnly'),
      includeParking: choices.has('includeParking'),
      involved: INVOLVED.map(({ id }) => id).filter((id) => choices.has(id)),
      times: TIMES.map(({ id }) => id).filter((id) => selectedTimes.has(id)),
      types: CRASH_TYPES.map(({ id }) => id).filter((id) => choices.has(id)),
      years: years.filter((year) => selectedYears.has(year)),
    }
    const province = choices.delete('province')
    return {
      excluded,
      filters,
      hasCrashWords,
      hasFilters: choices.size > 0 || selectedTimes.size > 0 || selectedYears.size > 0,
      ignored: (used?: Set<number>) =>
        tokens
          .filter((_, i) => ignored.has(i) || (remaining.has(i) && !used?.has(i)))
          .map(({ raw }) => raw),
      most,
      place: placeText(text, tokens, place),
      placeTokens: place,
      province,
      remaining: placeText(text, tokens, remaining),
      remainingTokens: remaining,
    }
  }
}

function hasPlace(start: number, end: number, place: Set<number>): boolean {
  for (let i = start; i < end; i++) if (place.has(i)) return true
  return false
}

// Keep the separators that Place search uses for intersections and Municipality qualifiers.
function placeText(text: string, tokens: Token[], selection: Set<number>): string {
  let place = ''
  let previous = -1
  for (let i = 0; i < tokens.length; i++) {
    if (!selection.has(i)) continue
    const token = tokens[i]!
    if (previous !== -1) {
      const gap = text.slice(tokens[previous]!.end, token.start)
      place += /^\s*(?:(?:[,&/]|and\b|at\b)\s*)*$/i.test(gap) ? gap : ' '
    }
    place += token.raw
    previous = i
  }
  return place
}

const YEAR_RANGE = /^(\d{4})\s*(?:to|until|[-–—])\s*(\d{4})\b/i
const CLOCK =
  '(noon|midnight|(?:1[0-2]|0?[1-9])(?::[0-5]\\d)?)(?:\\s*([ap]\\.?m)\\.?)?(?![a-z0-9:])'
const HOUR_RANGE = new RegExp(`^${CLOCK}\\s*(?:to|until|and|[-–—])\\s*${CLOCK}`, 'i')
const HOUR = new RegExp(`^(?:(after|before)\\s+)?${CLOCK}`, 'i')

function minuteOfDay(clock: string, half?: string): number | undefined {
  if (clock.toLowerCase() === 'midnight') return 0
  if (clock.toLowerCase() === 'noon') return 720
  if (!half) return
  const [hour, minute = 0] = clock.split(':').map(Number)
  return (hour! % 12) * 60 + minute + (half.toLowerCase().startsWith('p') ? 720 : 0)
}

function readHours(text: string): { from: number; length: number; to: number } | undefined {
  const range = HOUR_RANGE.exec(text)
  if (range) {
    const [matched, first, firstHalf, last, lastHalf] = range
    const from = minuteOfDay(first!, firstHalf ?? lastHalf)
    const to = minuteOfDay(last!, lastHalf)
    if (from !== undefined && to !== undefined && from !== to) {
      return { from, length: matched.length, to: to < from ? to + 1440 : to }
    }
    return
  }
  const hour = HOUR.exec(text)
  if (!hour) return
  const [matched, direction, clock, half] = hour
  const minute = minuteOfDay(clock!, half)
  if (minute === undefined) return
  return {
    from: direction?.toLowerCase() === 'before' ? 0 : minute,
    length: matched.length,
    to: direction?.toLowerCase() === 'after' ? 1440 : minute + Number(!direction),
  }
}
