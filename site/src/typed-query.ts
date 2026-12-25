// Reads a typed search: which words name a Place, and what the rest ask of the map.
import {
  CRASH_TYPES,
  type CrashTypeId,
  type FilterState,
  INVOLVED,
  type InvolvedId,
  type TimeId,
  TIMES,
} from './filters'
import type { SearchIndex } from './search-index'
import { isUnfinished, nameWords, streetWord, streetWords } from './search-words'

type Choice = 'casualtyOnly' | 'includeParking' | 'province' | CrashTypeId | InvolvedId | TimeId

// What a visitor can type for each choice.
const SPELLINGS: Record<Choice, string> = {
  afternoon: 'afternoon|afternoons',
  animal: 'animal|animals|wildlife|deer|moose|elk|bear',
  casualtyOnly:
    'injury or death only|injury or death|injuries or deaths|injury|injuries|injured|death|deaths|fatal|fatalities|deadly|killed|casualty|casualties|hurt',
  cyclist: 'cyclist|cyclists|cycling|bike|bikes|bicycle|bicycles|biking',
  evening: 'evening|evenings',
  'head-on': 'head on',
  'heavy-vehicle': 'heavy vehicle|heavy vehicles|semi|semis|semi truck|semi trucks|truck|trucks',
  includeParking:
    'include parking|including parking|parking crash|parking crashes|parking lot|parking lots|parked vehicle|parked vehicles|parked car|parked cars',
  morning: 'morning|mornings',
  motorcycle: 'motorcycle|motorcycles|motorcyclist|motorcyclists|motorbike|motorbikes',
  other: 'other crash type',
  overnight: 'overnight',
  pedestrian: 'pedestrian|pedestrians|walking|on foot',
  province: 'bc|b c|british columbia|province|the province',
  'rear-end': 'rear end|rear ends|rear ended|rearend',
  'side-impact': 'side impact|side impacts|t bone|t boned',
  sideswipe: 'sideswipe|sideswipes|side swipe|sideswiped',
  'single-vehicle': 'single vehicle|single car|one vehicle|one car',
  unclear: 'unclear|undetermined',
}
// Night is both of the Times of day from 6 pm to 6 am.
const NIGHT =
  'night|nights|nighttime|night time|late night|late nights|late at night|last night|tonight|tonite'

const phrases = new Map<string, Choice[]>()
for (const [choice, spellings] of Object.entries(SPELLINGS)) {
  for (const phrase of spellings.split('|')) phrases.set(phrase, [choice as Choice])
}
for (const phrase of NIGHT.split('|')) phrases.set(phrase, ['overnight', 'evening'])

const crashWords = new Set(
  'crash crashes accident accidents collision collisions car cars vehicle vehicles traffic driver drivers'.split(
    ' ',
  ),
)
const negative = new Set(
  'no not without except excluding exclude excludes excluded never dont doesnt isnt arent wasnt werent'.split(
    ' ',
  ),
)
const filler = new Set(
  'a an the in at on near of and or to from between since after before during by with involving involve involves that where when happened happen happens show me only all are is was were location locations place places intersection intersections'.split(
    ' ',
  ),
)
// Understood, but the map can't filter by them.
const unread = new Set(['last year', 'this year'])

// Everything but numbers that the end of a search could still be on the way to.
const vocabulary = [
  ...phrases.keys(),
  ...unread,
  ...crashWords,
  ...negative,
  ...filler,
  'most',
  'am',
  'pm',
  'noon',
  'midnight',
]
// A filter phrase of two words or more can be told apart from a name once it has two words.
const longFilterPhrases = [...phrases.keys(), ...unread].filter((phrase) => phrase.includes(' '))
const longestPhrase = Math.max(...vocabulary.map((phrase) => phrase.split(' ').length))

const POSTAL_CODE = /(?<![\p{L}\d])[a-z]\d[a-z](?:[ -]?\d(?:[a-z]\d?)?)?(?![\p{L}\d])/giu
const HOUSE_NUMBER = /^\d+[a-z]?$/i
// Any other number of four digits is a house number.
const YEAR = /^(?:19|20)\d\d$/
// The street types that make "truck rd" a street, even when no street has that name.
const STREET_TYPE = /^(?:st|street|ave|avenue|rd|road|dr|drive)$/

interface Token {
  end: number
  raw: string
  start: number
  word: string
}

/** Words that may name a Place, and where they are in the search. */
export interface PlaceWords {
  doubt?: Doubt
  text: string
  tokens: Set<number>
}

/** Words beside filter or crash words that may not be part of any Place. */
export interface Doubt {
  /** Whether they are written as a street: with a type, a number or a crossing. */
  street: boolean
  /** The Municipalities named in full. */
  towns: string[]
  words: string[]
}

export function createQueryReader(index: SearchIndex, years: readonly number[]) {
  const names = createNames(index, years)

  // The start of a search that may still be what it asks for, while the words after it are typed.
  function wordsBefore(text: string, tokens: Token[], named: Set<number>, typing: number) {
    const words = tokens.map(({ word }) => word)
    const upTo = (i: number) => text.slice(0, tokens[i]!.start)
    let end = 0
    while (named.has(end)) end++
    // After a town, filler words may lead to a filter. After a street, "and" and "at" lead to the
    // crossing street.
    const whole =
      end > 0 &&
      end < tokens.length &&
      (names.isMunicipality(words.slice(0, end))
        ? words.slice(end).every((word, i) => filler.has(word) || end + i >= typing)
        : end === typing && !/^(?:and|at)$/.test(words[end]!) && !/[,&/]\s*$/.test(upTo(end)))
    // "named" words are kept even when Place search finds something in the whole text.
    if (whole) return { named: true, text: upTo(end) }
    if (typing && typing < tokens.length && !named.has(tokens.length - 1)) {
      return { named: false, text: upTo(typing) }
    }
  }

  return (input: string) => {
    const text = names.join(input)
    const tokens = tokensIn(text)
    const words = tokens.map(({ word }) => word)
    const { named, towns } = names.find(tokens, words)
    const postal = tokensWithin(tokens, text.matchAll(POSTAL_CODE))
    const typing = stillTyping(text, tokens, words)

    const choices = new Set<Choice>()
    const chosenYears = new Set<number>()
    const unknown = new Set<number>()
    const pending: number[] = []
    const ignored = new Set<number>()
    const excluded: string[] = []
    const crashes: number[] = []
    let most = false
    for (let i = 0; i < tokens.length; i++) {
      if (named.has(i) || postal.has(i)) continue
      const { raw, start, word } = tokens[i]!

      const time = readTime(text.slice(start), years)
      if (time) {
        let end = i
        while (tokens[end] && tokens[end]!.start < start + time.length) end++
        if (end > i && !overlaps(named, i, end)) {
          for (const choice of time.times) choices.add(choice)
          for (const year of time.years) chosenYears.add(year)
          if (!time.times.length && !time.years.length) {
            for (let j = i; j < end; j++) if (/^\d/.test(tokens[j]!.raw)) ignored.add(j)
          }
          i = end - 1
          continue
        }
      }

      let length = Math.min(longestPhrase, tokens.length - i)
      for (; length; length--) {
        if (overlaps(named, i, i + length)) continue
        const phrase = words.slice(i, i + length).join(' ')
        const chosen = phrases.get(phrase)
        if (chosen) for (const choice of chosen) choices.add(choice)
        else if (unread.has(phrase)) for (let j = i; j < i + length; j++) ignored.add(j)
        else continue
        break
      }
      if (length) {
        i += length - 1
        continue
      }

      // An unfinished "no" may be the start of "noon" or "north".
      const halfTyped = word === 'no' && i === tokens.length - 1 && isUnfinished(text)
      if (negative.has(word) && !halfTyped) excluded.push(raw)
      else if (word === 'most') most = true
      else if (crashWords.has(word)) crashes.push(i)
      else if (YEAR.test(raw)) {
        if (years.includes(Number(raw))) chosenYears.add(Number(raw))
        else ignored.add(i)
      } else if (!filler.has(word)) {
        if (i >= typing) pending.push(i)
        else unknown.add(i)
      }
    }

    // When the rest of the search says something, a half-typed last word waits to be finished.
    const chosen = choices.size > 0 || chosenYears.size > 0 || most
    const understood = chosen || crashes.length > 0
    if (!understood) for (const i of pending) unknown.add(i)

    const province = choices.delete('province')
    const filters: FilterState = {
      casualtyOnly: choices.has('casualtyOnly'),
      includeParking: choices.has('includeParking'),
      involved: INVOLVED.map(({ id }) => id).filter((id) => choices.has(id)),
      times: TIMES.map(({ id }) => id).filter((id) => choices.has(id)),
      types: CRASH_TYPES.map(({ id }) => id).filter((id) => choices.has(id)),
      years: years.filter((year) => chosenYears.has(year)),
    }

    // The names and unknown words together, then the names alone.
    const candidates: PlaceWords[] = []
    for (const selection of [new Set([...named, ...unknown]), named]) {
      const place = placeWords(text, tokens, selection)
      if (place.text && place.text !== candidates[0]?.text) candidates.push(place)
    }
    if (understood && unknown.size && candidates[0]) {
      const extra = [...unknown].map((i) => words[i]!)
      const street =
        extra.some((word) => /^\d/.test(word) || streetWord(word).startsWith(':')) ||
        /[&/]|\b(?:and|at)\b/i.test(candidates[0].text)
      candidates[0].doubt = { street, towns, words: extra }
    }

    // With nothing else understood, Place search can fall back to the words before the ending. A
    // crash word still being typed may be the start of a name, as in "kelowna car".
    const settled = chosen || crashes.some((i) => i < tokens.length - 1 || !isUnfinished(text))
    const before = settled ? undefined : wordsBefore(text, tokens, named, typing)

    // "rear e" is waiting to be "rear end", unless a name starts that way.
    const started = words.join(' ') + (isUnfinished(text) ? '' : ' ')
    const waiting =
      !understood &&
      !named.size &&
      words.length > 1 &&
      longFilterPhrases.some((phrase) => phrase !== started && phrase.startsWith(started)) &&
      !names.startsName(started)

    return {
      before,
      candidates,
      /** The words read as "crash". */
      crashWords: crashes.map((i) => words[i]!),
      excluded,
      filters,
      hasFilters: choices.size > 0 || chosenYears.size > 0,
      /** The words nothing was made of, given the ones Place search used. */
      ignored: (used?: Set<number>) =>
        tokens
          .filter((_, i) => ignored.has(i) || (unknown.has(i) && !used?.has(i)))
          .map(({ raw }) => raw),
      most,
      /** The last word, if it may still be getting typed. */
      partial: isUnfinished(text) ? words.at(-1) : undefined,
      postalCode: postal.size > 0,
      province,
      /** The search as Place search should read it. */
      text,
      waiting,
    }
  }
}

// Which words name a street or a Municipality, and so are not read as anything else.
function createNames(index: SearchIndex, years: readonly number[]) {
  const municipalities = new Set(index.municipalityWords.map((name) => name.join(' ')))
  // Only streets Place search can find, so "parking lot" stays a filter.
  const listed = index.streetNames.filter(
    (_, id) => index.searchableStreets[id] || index.names.streetAliases[id],
  )
  const streets = new Set(
    listed.flatMap((spellings) => spellings.flatMap((name) => (name ? [name.join(' ')] : []))),
  )
  // Street names without their type and direction, such as "bear creek" and "morningstar".
  const untyped = new Set(
    listed
      .map(([name]) => name.filter((word) => !word.startsWith(':')))
      // "3 and 6", left of "Hwy 3 and 6", is not a name.
      .filter((name) => name.some((word) => word !== 'and' && /\p{L}/u.test(word)))
      .map((name) => name.join(' ')),
  )
  let longest = 0
  for (const name of streets) longest = Math.max(longest, name.split(' ').length + 3)
  for (const name of index.municipalityWords) longest = Math.max(longest, name.length)

  const isMunicipality = (span: string[]) => municipalities.has(span.join(' '))
  const isStreet = (span: string[]) =>
    // A bare filter word needs a street type or other name words to be read as a street.
    streets.has(streetWords(span).join(' ')) && (span.length > 1 || !phrases.has(span[0]!))

  const isUntypedStreet = (span: string[]) => {
    if (span.length < 2) return false
    // "deer kelowna" is a filter and a Municipality, whatever streets there are.
    for (let i = 1; i < span.length; i++) {
      if (phrases.has(span.slice(0, i).join(' ')) && isMunicipality(span.slice(i))) return false
    }
    const name = span
      .join(' ')
      .replace(/^st /, 'saint ')
      .replace(/^number (?=\d)/, 'no ')
    if (untyped.has(name)) return true
    return span.length === 2 && phrases.has(span[0]!) && STREET_TYPE.test(span[1]!)
  }

  // Every name as it is written, made only if a search needs it.
  let written: string[] | undefined

  return {
    find(tokens: Token[], words: string[]) {
      const named = new Set<number>()
      const towns: string[] = []
      for (let i = 0; i < words.length; i++) {
        for (let end = Math.min(i + longest, words.length); end > i; end--) {
          const span = words.slice(i, end)
          const typed = isStreet(span)
          const short = !typed && isUntypedStreet(span)
          if (!typed && !short && !isMunicipality(span)) continue
          if (!typed && !short) towns.push(span.join(' '))
          // A civic number belongs to its street. Before a short name, a year stays a year.
          const number = tokens[i - 1]?.raw
          if (
            number &&
            HOUSE_NUMBER.test(number) &&
            (typed || (short && !years.includes(Number(number))))
          ) {
            named.add(i - 1)
          }
          for (; i < end; i++) named.add(i)
          i--
          break
        }
      }
      return { named, towns }
    },

    isMunicipality,

    /** Makes one word of a street name typed as two, such as "morning star". */
    join(text: string): string {
      const tokens = tokensIn(text)
      // From the end, so the positions still to be read don't move.
      for (let i = tokens.length - 2; i >= 0; i--) {
        const first = tokens[i]!
        const second = tokens[i + 1]!
        const pair = `${first.word} ${second.word}`
        if (!phrases.has(first.word) || phrases.has(pair) || untyped.has(pair)) continue
        if (vocabulary.some((phrase) => `${phrase} `.startsWith(`${second.word} `))) continue
        const gap = text.slice(first.end, second.start)
        if (/^\s+$/.test(gap) && untyped.has(first.word + second.word)) {
          text = text.slice(0, first.end) + text.slice(second.start)
        }
      }
      return text
    },

    /** Whether a street or Municipality name is, or starts with, what was typed. */
    startsName(typed: string): boolean {
      written ??= [
        ...index.names.streets.filter(
          (_, id) => index.searchableStreets[id] || index.names.streetAliases[id],
        ),
        ...index.names.municipalities,
      ].map((name) => nameWords(name).join(' '))
      return written.some((name) => name === typed || name.startsWith(typed))
    },
  }
}

function tokensIn(text: string): Token[] {
  return [...text.matchAll(/[\p{L}\d][\p{L}\p{M}\d'’ʼʻ]*/gu)].map((match) => ({
    end: match.index + match[0].length,
    raw: match[0],
    start: match.index,
    word: nameWords(match[0])[0]!,
  }))
}

function tokensWithin(tokens: Token[], matches: Iterable<RegExpExecArray>): Set<number> {
  const within = new Set<number>()
  for (const match of matches) {
    tokens.forEach(({ start }, i) => {
      if (start >= match.index && start < match.index + match[0].length) within.add(i)
    })
  }
  return within
}

function overlaps(selection: Set<number>, start: number, end: number): boolean {
  for (let i = start; i < end; i++) if (selection.has(i)) return true
  return false
}

// A number that may still become a year or a time. An hour may have a space, and the start of its
// "a.m." or "p.m.", after it.
const UNFINISHED_NUMBER =
  /(?<![\p{L}\d:])(?:(?:1[0-2]|0?[1-9])(?::[0-5]?\d?)?\s*(?:[ap]\.?(?:m\.?)?\s*)?|\d{1,2}|(?:19|20)\d)$/iu

const AFTER_A_TIME = /(?:\b(?:19|20)\d\d|\d\s*[ap]\.?m\.?|\bnoon|\bmidnight)\s*$/i

/** The first token of an ending that could still become a filter word, a year or a time. */
function stillTyping(text: string, tokens: Token[], words: string[]): number {
  const unfinished = isUnfinished(text)
  let typing = tokens.length
  for (let length = Math.min(longestPhrase, words.length); length; length--) {
    const ending = words.slice(-length).join(' ') + (unfinished ? '' : ' ')
    if (vocabulary.some((phrase) => phrase.startsWith(ending))) {
      typing -= length
      break
    }
  }

  const number = UNFINISHED_NUMBER.exec(text)
  if (number) {
    // In "main and 4" the number is the crossing street, but not after a year or a time.
    const crossing = /(?:\band\b|[&/])\s*$/i.exec(text.slice(0, number.index))
    if (!crossing || AFTER_A_TIME.test(text.slice(0, crossing.index))) {
      const first = tokens.findIndex(({ start }) => start >= number.index)
      if (first !== -1) typing = Math.min(typing, first)
    }
  }
  return typing
}

// Keep the separators that Place search uses for intersections and Municipality qualifiers.
function placeWords(text: string, tokens: Token[], selection: Set<number>): PlaceWords {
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
  return { text: place, tokens: selection }
}

/** Times of day and years that take more than one word to say. */
interface Time {
  length: number
  times: TimeId[]
  years: number[]
}

function readTime(text: string, years: readonly number[]): Time | undefined {
  return readHours(text) ?? readYears(text, years) ?? readBareHours(text)
}

const YEAR_RANGE =
  /^(?:between\s+(\d{4})\s+and|(\d{4})\s*(?:to|until|[-–—]))\s*(\d{4})(?![\p{L}\d])/iu
const YEARS_FROM =
  /^(since|from|after|before)\s+((?:19|20)\d\d)(?![\p{L}\d])(?!\s*(?:to|until|[-–—])\s*\d{4})/iu

function readYears(text: string, years: readonly number[]): Time | undefined {
  const range = YEAR_RANGE.exec(text)
  if (range) {
    const ends = [Number(range[1] ?? range[2]), Number(range[3])]
    const [from, to] = [Math.min(...ends), Math.max(...ends)]
    const known = years.includes(from) && years.includes(to)
    const chosen = known ? years.filter((year) => year >= from && year <= to) : []
    return { length: range[0].length, times: [], years: chosen }
  }
  const open = YEARS_FROM.exec(text)
  if (!open) return
  const direction = open[1]!.toLowerCase()
  const typed = Number(open[2])
  const chosen = years.filter((year) =>
    direction === 'before' ? year < typed : direction === 'after' ? year > typed : year >= typed,
  )
  return { length: open[0].length, times: [], years: chosen }
}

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

function readHours(text: string): Time | undefined {
  const range = HOUR_RANGE.exec(text)
  if (range) {
    const [matched, first, firstHalf, last, lastHalf] = range
    const from = minuteOfDay(first!, firstHalf ?? lastHalf)
    const to = minuteOfDay(last!, lastHalf)
    if (from !== undefined && to !== undefined && from !== to) {
      return timesBetween(matched.length, from, to < from ? to + 1440 : to)
    }
  }
  const hour = HOUR.exec(text)
  if (!hour) return
  const [matched, direction, clock, half] = hour
  const minute = minuteOfDay(clock!, half)
  if (minute === undefined) return
  return timesBetween(
    matched.length,
    direction?.toLowerCase() === 'before' ? 0 : minute,
    direction?.toLowerCase() === 'after' ? 1440 : minute + Number(!direction),
  )
}

// Rounds out to the Time of day blocks, using the next occurrence of each after the start.
function timesBetween(length: number, from: number, to: number): Time {
  const times = TIMES.filter((_, i) => {
    const block = i * 360
    const start = from < block + 360 ? block : block + 1440
    return start < to && from < to
  }).map(({ id }) => id)
  return { length, times, years: [] }
}

// "between 3 and 6" is a time that can't be read without a.m. or p.m., not part of a Place.
const BARE_START = /^(?:between|from|after|before)\s+(?=\d)/i
const BARE_HOURS =
  /^\d{1,2}(?::\d\d)?(?:\s*(?:to|until|and|[-–—])\s*\d{1,2}(?::\d\d)?)?(?![\p{L}\d:])(?!\s*(?:and\b|&)\s*\p{L})/iu

function readBareHours(text: string): Time | undefined {
  const start = BARE_START.exec(text)
  if (!start) return
  const rest = text.slice(start[0].length)
  const hours = !readHours(rest) && BARE_HOURS.exec(rest)
  if (hours) return { length: start[0].length + hours[0].length, times: [], years: [] }
}
