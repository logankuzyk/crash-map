import words from '@words'

import { createCounter } from './count'
import type { FilterState } from './filters'
import { type BlockRange, locationName } from './names'
import type { Bounds, Point, SearchIndex, Street } from './search-index'
import {
  isUnfinished,
  isWordPrefix,
  nameWords,
  prepareQuery,
  streetWord,
  streetWords,
  typeTypos,
  typoCost,
} from './search-words'
import { createQueryReader, type Doubt } from './typed-query'

export type Place =
  | {
      address: 'exact' | 'nearest'
      block: BlockRange
      kind: 'block'
      location: number
      municipality: string
      name: string
      streets: [string]
    }
  | {
      address?: 'whole-street'
      bounds: Bounds
      kind: 'street'
      municipality: string
      streets: [string]
    }
  | {
      alsoStreet?: string
      kind: 'intersection' | 'named'
      location: number
      municipality: string
      name: string
      streets: string[]
    }
  | { bounds: Bounds; kind: 'municipality'; municipality: string }

export type PlaceSearch =
  | { kind: 'empty' | 'postal-code' }
  | { kind: 'matches'; outsideMunicipality?: true; places: Place[]; requestedMunicipality?: string }
  | { kind: 'no-match'; message: string }

export type SearchTarget = { bounds: Bounds; kind: 'area' } | { kind: 'location'; location: number }

export interface TypedResult {
  filters: FilterState
  ignored: string[]
  most: boolean
  place?: Place
  province: boolean
  target?: SearchTarget
}

type PlaceMatches = Extract<PlaceSearch, { kind: 'matches' }>

export type SearchResult =
  | {
      first: TypedResult
      kind: 'typed'
      outsideMunicipality?: true
      places: Place[]
      requestedMunicipality?: string
    }
  | { ignored: string[]; kind: 'no-match' }
  | { kind: 'negative'; words: string[] }
  | Exclude<PlaceSearch, { kind: 'no-match' }>

export function createSearch(index: SearchIndex, years: readonly number[]) {
  const read = createQueryReader(index, years)
  const count = createCounter(index.crashes, years)
  const provinceBounds = index.municipalities.reduce<Bounds | undefined>((all, municipality) => {
    if (!municipality) return all
    const bounds = municipality.bounds
    return all
      ? [
          Math.min(all[0], bounds[0]),
          Math.min(all[1], bounds[1]),
          Math.max(all[2], bounds[2]),
          Math.max(all[3], bounds[3]),
        ]
      : bounds
  }, undefined)

  return (input: string, view?: Bounds | Point): SearchResult => {
    const query = read(input)
    if (query.excluded.length) {
      return { kind: 'negative', words: query.excluded }
    }
    if (query.waiting) return { kind: 'empty' }
    const { candidates } = query
    if (query.postalCode && !candidates.length) return { kind: 'postal-code' }
    const noMatch = (): SearchResult => {
      const ignored = query.ignored()
      return ignored.length ? { ignored, kind: 'no-match' } : { kind: 'empty' }
    }

    // Without filters, a search that Place search reads whole is a Place search.
    const onlyPlace = !query.hasFilters && !query.most
    if (onlyPlace && !(query.province && !candidates.length)) {
      const places = searchPlaces(index, query.text, view)
      if (places.kind === 'postal-code') return places
      // A last word that may become a filter word doesn't take over from the words before it.
      const { before, crashWords } = query
      if (before && (places.kind === 'matches' ? before.named : !crashWords.length)) {
        const found = searchPlaces(index, before.text, view)
        if (found.kind === 'matches') return found
      }
      // Crash words that only look a little like a name's words are crash words.
      if (
        places.kind === 'matches' &&
        spells(index, places.places[0]!, crashWords, query.partial)
      ) {
        return places
      }
      if (!query.province && !crashWords.length) return noMatch()
    }

    let matches: PlaceMatches | undefined
    let used: Set<number> | undefined
    for (const { doubt, text, tokens } of candidates) {
      const found = searchPlaces(index, text, view)
      if (found.kind === 'matches' && (!doubt || trusts(index, found, doubt, query.partial))) {
        matches = found
        used = tokens
        break
      }
    }
    if (onlyPlace && !query.province && !matches) return noMatch()

    const place = matches?.places[0]
    let target: SearchTarget | undefined
    if (query.most) {
      if (place || query.province) {
        const location = mostCrashes(index, count(query.filters).perLocation, place)
        if (location !== undefined) target = { kind: 'location', location }
      }
    } else if (place) {
      target =
        'location' in place
          ? { kind: 'location', location: place.location }
          : { bounds: place.bounds, kind: 'area' }
    } else if (query.province && provinceBounds) {
      target = { bounds: provinceBounds, kind: 'area' }
    }
    return {
      first: {
        filters: query.filters,
        ignored: query.ignored(used),
        most: query.most,
        ...(place && { place }),
        province: query.province,
        ...(target && { target }),
      },
      kind: 'typed',
      ...(matches?.outsideMunicipality && {
        outsideMunicipality: true,
        requestedMunicipality: matches.requestedMunicipality,
      }),
      places: matches?.places ?? [],
    }
  }
}

// Beside filter or crash words, a word Place search can only guess at, or find in another town, is
// more likely no part of a Place: "dangerous crashes in surrey" is Surrey. A street written as one
// still allows for typos in the town named, and for the closest matches outside it.
function trusts(
  index: SearchIndex,
  found: PlaceMatches,
  { street, towns, words }: Doubt,
  partial?: string,
): boolean {
  if (!towns.length && !found.outsideMunicipality) return true
  const place = found.places[0]!
  const elsewhere =
    found.outsideMunicipality || !towns.includes(nameWords(place.municipality).join(' '))
  const spelled = spells(index, place, words, partial)
  return street ? !elsewhere || spelled : !elsewhere && spelled
}

// Whether each word is one of the Place's names' words. Only an unfinished word may be its start.
function spells(
  index: SearchIndex,
  place: Place,
  words: string[],
  partial: string | undefined,
): boolean {
  const names =
    place.kind === 'municipality'
      ? [nameWords(place.municipality)]
      : place.streets.flatMap((street) => index.streetNames[index.names.streets.indexOf(street)]!)
  return words.every(
    (word, i) =>
      // A Block's house number is not in its street's name.
      (i === 0 && place.kind === 'block' && /^\d/.test(word)) ||
      names.some((name) =>
        name?.some(
          (part) => part === streetWord(word) || (word === partial && isWordPrefix(word, part)),
        ),
      ),
  )
}

function mostCrashes(index: SearchIndex, counts: Uint32Array, place?: Place): number | undefined {
  if (place && 'location' in place) return counts[place.location] ? place.location : undefined
  const { names } = index
  const municipality = place && names.municipalities.indexOf(place.municipality)
  const street = place?.kind === 'street' ? names.streets.indexOf(place.streets[0]) : undefined
  let best: number | undefined
  let most = 0
  for (let i = 0; i < counts.length; i++) {
    const crashes = counts[i]!
    if (crashes <= most) continue
    if (municipality !== undefined && names.municipalityId[i] !== municipality) continue
    if (street !== undefined && !names.streetIds[i]!.includes(street)) continue
    best = i
    most = crashes
  }
  return best
}

const SUGGESTIONS = 8
const NO_MATCH = Infinity
// Extra street types and directions are kept below one unit of match quality.
const QUALITY_UNIT = 100
const NO_PLACE: PlaceSearch = { kind: 'no-match', message: words.search.no_match }

export function searchPlaces(
  index: SearchIndex,
  input: string,
  view?: Bounds | Point,
): PlaceSearch {
  const { postalCode, text } = prepareQuery(input)
  if (postalCode) return { kind: 'postal-code' }
  const words = nameWords(text)
  if (!words.length) return { kind: 'empty' }

  const costs: SearchCosts = { streets: new Map(), words: new Map() }
  const comma = text.lastIndexOf(',')
  if (comma !== -1) {
    const suffix = nameWords(text.slice(comma + 1))
    const municipalities = suffix.length
      ? matchMunicipalities(index, suffix, isUnfinished(text), costs)
      : undefined
    if (!municipalities || municipalities.size) {
      return findQualifiedPlaces(index, text.slice(0, comma) + ' ', municipalities, costs, view)
    }
  }

  const qualifier = municipalityAtEdge(index, text, words, 'end')
  if (qualifier)
    return findQualifiedPlaces(index, qualifier.text, qualifier.municipalities, costs, view, text)

  const found = findPlaces(index, text, undefined, costs, view)
  if (found.kind === 'matches') return found
  const inferred =
    municipalityAtEdge(index, text, words, 'start') ??
    municipalityAtEdge(index, text, words, 'end', true)
  return inferred
    ? findQualifiedPlaces(index, inferred.text, inferred.municipalities, costs, view)
    : found
}

interface SearchCosts {
  streets: Map<string, number[] | undefined>
  words: Map<string, Map<string, number>>
}

function findQualifiedPlaces(
  index: SearchIndex,
  text: string,
  municipalities: Set<number> | undefined,
  costs: SearchCosts,
  view: Bounds | Point | undefined,
  unqualifiedText?: string,
): PlaceSearch {
  const found = findPlaces(index, text, municipalities, costs, view)
  if (!municipalities || found.kind === 'matches') return found
  if (unqualifiedText) {
    const wholeText = findPlaces(index, unqualifiedText, undefined, costs, view)
    if (wholeText.kind === 'matches') return wholeText
  }

  const nearby: Bounds[] = []
  for (const id of municipalities) {
    const bounds = index.municipalities[id]?.bounds
    if (bounds) nearby.push(bounds)
  }
  const closest = findPlaces(index, text, undefined, costs, view, nearby)
  if (closest.kind !== 'matches') return closest
  const [requested] = municipalities
  return { ...closest, requestedMunicipality: index.names.municipalities[requested!] }
}

function findPlaces(
  index: SearchIndex,
  text: string,
  municipalities: Set<number> | undefined,
  costs: SearchCosts,
  view: Bounds | Point | undefined,
  nearby?: Bounds[],
): PlaceSearch {
  const words = nameWords(text)
  if (!words.length) return NO_PLACE

  const unfinished = isUnfinished(text)
  const direct = streetScores(index, words, unfinished, costs)
  const arms = text.split(/[,/&]|\b(?:and|at)\b/i).map(nameWords)
  const crossings: number[][][] = []
  if (arms.length > 1) {
    const scores = arms
      .filter((arm) => arm.length)
      .map((arm, i) => streetScores(index, arm, unfinished && i === arms.length - 1, costs))
    if (scores.length && scores.every((score) => score !== undefined)) crossings.push(scores)
  } else {
    for (let i = 1; i < words.length; i++) {
      const left = streetScores(index, words.slice(0, i), false, costs)
      if (!left) continue
      const right = streetScores(index, words.slice(i), unfinished, costs)
      if (right) crossings.push([left, right])
    }
  }

  const number = arms.length === 1 && words.length > 1 ? /^\s*(\d+)[a-z]?(?=\s)/i.exec(text) : null
  const houseNumber = number ? Number(number[1]) : undefined
  const addresses =
    houseNumber === undefined ? undefined : streetScores(index, words.slice(1), unfinished, costs)

  const ranked: Ranked[] = []
  const allowed = (municipalityId: number) => !municipalities || municipalities.has(municipalityId)

  if (!municipalities) {
    const score = nameMatcher(index, words, unfinished, costs)
    const typed = words.join(' ')
    const hasPrefix = (typed.match(/\p{L}/gu)?.length ?? 0) >= 4
    for (const [id, municipality] of index.municipalities.entries()) {
      if (!municipality) continue
      const name = index.municipalityWords[id]!
      const full = name.join(' ')
      // Typed in full, the Municipality comes before nearby streets named after it.
      const cost =
        full === typed ? -QUALITY_UNIT : hasPrefix && full.startsWith(typed) ? 0 : score(name)
      if (cost < NO_MATCH) {
        ranked.push({
          bounds: municipality.bounds,
          crashes: municipality.crashes,
          place: () => ({
            bounds: municipality.bounds,
            kind: 'municipality',
            municipality: index.names.municipalities[id]!,
          }),
          score: cost,
        })
      }
    }
  }

  const namedStreets = new Map<number, Map<number, Bounds>>()
  const typedStreet = streetWords(words)
  for (const location of index.namedLocations) {
    const municipality = index.names.municipalityId[location]!
    if (!allowed(municipality)) continue
    const id = index.names.streetIds[location]![0]!
    const label = index.streetNames[id]![0]
    const score = Math.min(
      direct?.[id] ?? NO_MATCH,
      leadingNameScore(typedStreet, label, unfinished),
    )
    if (score < NO_MATCH) {
      const place = atLocation(index, location, score, () =>
        locationPlace(index, location, 'named'),
      )
      const inMunicipalities = namedStreets.get(id) ?? new Map<number, Bounds>()
      inMunicipalities.set(municipality, place.bounds)
      namedStreets.set(id, inMunicipalities)
      ranked.push(place)
    }
  }

  for (const street of index.streets) {
    if (!allowed(street.municipalityId)) continue
    const score = direct?.[street.streetId] ?? NO_MATCH
    const address = addresses?.[street.streetId] ?? NO_MATCH
    if (score < NO_MATCH && index.searchableStreets[street.streetId]) {
      // Rank duplicate street suggestions from the named Location so the view can't split them.
      const named = namedStreets.get(street.streetId)
      const bounds = named?.get(street.municipalityId)
      const fit = fitStreet(index, street, score)
      ranked.push({ ...fit, alsoNamed: view ? !!bounds : !!named, bounds: bounds ?? fit.bounds })
    }
    if (address < NO_MATCH && score >= QUALITY_UNIT) {
      const block = findBlock(index, street, houseNumber!, address)
      if (block) ranked.push(block)
    }
  }

  const singleArm = arms.length === 1 && direct ? [direct] : undefined
  const intersections = crossings.length || singleArm ? index.intersections : []
  for (const location of intersections) {
    if (!allowed(index.names.municipalityId[location]!)) continue
    const ids = index.names.streetIds[location]!
    let score = NO_MATCH
    let match: number[][] | undefined
    for (const crossing of crossings) {
      const cost = intersectionScore(ids, crossing)
      if (cost < score) {
        score = cost
        match = crossing
      }
    }
    if (singleArm) {
      // A street match is more specific than an Intersection with only one of its arms typed.
      for (const id of ids) {
        if (!index.searchableStreets[id] && !index.names.streetAliases[id]) continue
        const cost = singleArm[0]![id]! + 10 * QUALITY_UNIT
        if (cost < score) {
          score = cost
          match = singleArm
        }
      }
    }
    if (score < NO_MATCH) {
      ranked.push(
        atLocation(index, location, score, () =>
          locationPlace(index, location, 'intersection', match),
        ),
      )
    }
  }
  return suggestions(ranked, view, nearby)
}

function matchMunicipalities(
  index: SearchIndex,
  words: string[],
  unfinished: boolean,
  costs: SearchCosts,
): Set<number> {
  if (unfinished) {
    const typed = words.join(' ')
    const prefixes = new Set<number>()
    index.municipalityWords.forEach((name, id) => {
      if (name.join(' ').startsWith(typed)) prefixes.add(id)
    })
    if (prefixes.size) return prefixes
  }

  const score = nameMatcher(index, words, unfinished, costs)
  let best = NO_MATCH
  const ids = new Set<number>()
  index.municipalityWords.forEach((name, id) => {
    const cost = score(name)
    if (cost === NO_MATCH || cost > best) return
    if (cost < best) ids.clear()
    best = cost
    ids.add(id)
  })
  return ids
}

function municipalityAtEdge(
  index: SearchIndex,
  text: string,
  words: string[],
  edge: 'end' | 'start',
  approximate = false,
) {
  const unfinished = approximate && isUnfinished(text)
  let length = 0
  let best = NO_MATCH
  const municipalities = new Set<number>()
  for (const [id, name] of index.municipalityWords.entries()) {
    if (name.length < length || !name.length || name.length > words.length) continue
    const offset = edge === 'end' ? words.length - name.length : 0
    let cost = 0
    for (const [i, word] of name.entries()) {
      const typed = words[offset + i]!
      if (word === typed) continue
      if (!approximate) {
        cost = NO_MATCH
        break
      }
      if (unfinished && offset + i === words.length - 1 && word.startsWith(typed)) {
        cost += 100
      } else if (/^\p{L}{4,}$/u.test(word) && /^\p{L}+$/u.test(typed)) {
        cost += typoCost(typed, word) ?? NO_MATCH
      } else {
        cost = NO_MATCH
      }
    }
    if (cost === NO_MATCH || (name.length === length && cost > best)) continue
    // A Municipality typed by itself is a Place, even when it ends in another Municipality's name.
    if (name.length === words.length) return
    if (name.length > length || cost < best) municipalities.clear()
    municipalities.add(id)
    length = name.length
    best = cost
  }
  if (municipalities.size) {
    const tokens = [...text.matchAll(/[\p{L}\d][\p{L}\p{M}\d'’ʼʻ]*/gu)]
    if (edge === 'end') {
      const rest = text.slice(0, tokens[words.length - length]!.index)
      if (/(?:[&/]|\b(?:and|at))\s*$/i.test(rest)) return
      return { municipalities, text: rest }
    }
    const lastWord = tokens[length - 1]!
    const rest = text.slice(lastWord.index + lastWord[0].length)
    if (/^\s*(?:[&/]|\b(?:and|at)\b)/i.test(rest)) return
    return { municipalities, text: text.slice(tokens[length]!.index) }
  }
}

interface Ranked {
  alsoFit?: () => Place
  alsoNamed?: boolean
  bounds: Bounds
  crashes: number
  place: () => Place
  score: number
}

function suggestions(ranked: Ranked[], view?: Bounds | Point, nearby?: Bounds[]): PlaceSearch {
  if (!ranked.length) return NO_PLACE
  const centre: Point | undefined =
    view?.length === 4 ? [(view[0] + view[2]) / 2, (view[1] + view[3]) / 2] : undefined
  const ordered = ranked.map((candidate) => ({
    ...candidate,
    centreDistance: distanceTo(candidate.bounds, centre),
    distance: distanceTo(candidate.bounds, view),
    municipalityDistance: nearby?.length
      ? Math.min(...nearby.map((bounds) => distanceTo(candidate.bounds, bounds)))
      : 0,
  }))
  ordered.sort(
    (a, b) =>
      a.municipalityDistance - b.municipalityDistance ||
      Math.floor(a.score / QUALITY_UNIT) - Math.floor(b.score / QUALITY_UNIT) ||
      a.distance - b.distance ||
      Number(!!a.alsoNamed) - Number(!!b.alsoNamed) ||
      a.centreDistance - b.centreDistance ||
      (view ? a.score - b.score : 0) ||
      b.crashes - a.crashes ||
      a.score - b.score,
  )
  const places: Place[] = []
  for (const { alsoFit, place } of ordered) {
    if (places.length === SUGGESTIONS) break
    if (alsoFit && places.length === SUGGESTIONS - 1) {
      places.push(alsoFit())
    } else {
      places.push(place())
      if (alsoFit) places.push(alsoFit())
    }
  }
  return { kind: 'matches', places, ...(nearby && { outsideMunicipality: true }) }
}

function fitStreet(
  index: SearchIndex,
  street: Street,
  score: number,
  address?: 'whole-street',
): Ranked {
  return {
    bounds: street.bounds,
    crashes: street.crashes,
    place: () => ({
      bounds: street.bounds,
      kind: 'street',
      municipality: index.names.municipalities[street.municipalityId]!,
      streets: [index.names.streets[street.streetId]!],
      ...(address && { address }),
    }),
    score,
  }
}

function findBlock(
  index: SearchIndex,
  street: Street,
  number: number,
  score: number,
): Ranked | undefined {
  let exact: number | undefined
  let width = Infinity
  let before: number | undefined
  let after: number | undefined
  let lower = -Infinity
  let upper = Infinity
  for (const location of street.blocks) {
    const [first, last, side] = index.names.block[location]!
    if (
      number >= first &&
      number <= last &&
      last - first < width &&
      (side === 'all' || number % 2 === (side === 'odd' ? 1 : 0))
    ) {
      exact = location
      width = last - first
    }
    const middle = (first + last) / 2
    if (middle <= number && middle > lower) {
      before = location
      lower = middle
    }
    if (middle >= number && middle < upper) {
      after = location
      upper = middle
    }
  }

  if (exact !== undefined) {
    return atLocation(index, exact, score, () => blockPlace(index, exact, 'exact'))
  }

  if (!index.searchableStreets[street.streetId]) return
  const wholeStreet = fitStreet(index, street, score + 2 * QUALITY_UNIT, 'whole-street')
  if (street.blocks.length < 2) return wholeStreet
  if (before === undefined || after === undefined) {
    // Extend the line through the two closest Block midpoints on the known side.
    const closest = before === undefined ? upper : lower
    let second: number | undefined
    let secondMiddle = 0
    let gap = Infinity
    for (const location of street.blocks) {
      const [first, last] = index.names.block[location]!
      const middle = (first + last) / 2
      const distance = Math.abs(middle - closest)
      if (distance > 0 && distance < gap) {
        second = location
        secondMiddle = middle
        gap = distance
      }
    }
    if (second === undefined) return wholeStreet
    if (before === undefined) {
      before = second
      lower = secondMiddle
    } else {
      after = second
      upper = secondMiddle
    }
  }
  if (after === undefined) return wholeStreet

  const [x1, y1] = point(index, before)
  const [x2, y2] = point(index, after)
  const fraction = upper === lower ? 0 : (number - lower) / (upper - lower)
  const estimate: Point = [x1 + fraction * (x2 - x1), y1 + fraction * (y2 - y1)]
  let nearest: number | undefined
  let metres = 250
  for (const location of street.blocks) {
    const [x, y] = point(index, location)
    const distance = distanceTo([x, y, x, y], estimate) * 111_195
    if (distance <= metres) {
      nearest = location
      metres = distance
    }
  }
  if (nearest === undefined) return wholeStreet
  const location = nearest
  return {
    ...atLocation(index, location, score + QUALITY_UNIT, () =>
      blockPlace(index, location, 'nearest'),
    ),
    alsoFit: wholeStreet.place,
  }
}

function blockPlace(index: SearchIndex, location: number, address: 'exact' | 'nearest'): Place {
  const { names } = index
  return {
    address,
    block: names.block[location]!,
    kind: 'block',
    location,
    municipality: names.municipalities[names.municipalityId[location]!]!,
    name: locationName(names, location),
    streets: [names.streets[names.streetIds[location]![0]!]!],
  }
}

function atLocation(
  index: SearchIndex,
  location: number,
  score: number,
  place: () => Place,
): Ranked {
  const [x, y] = point(index, location)
  return {
    bounds: [x, y, x, y],
    crashes: index.locationCounts[location]!,
    place,
    score,
  }
}

function locationPlace(
  index: SearchIndex,
  location: number,
  kind: 'intersection' | 'named',
  match?: number[][],
): Place {
  const { names } = index
  const ids = names.streetIds[location]!
  const omitted = names.omittedStreetIds[location]
  const alsoStreet = match && omitted ? matchedOmission(ids, match, omitted) : undefined
  return {
    ...(alsoStreet !== undefined && { alsoStreet: names.streets[alsoStreet]! }),
    kind,
    location,
    municipality: names.municipalities[names.municipalityId[location]!]!,
    name: locationName(names, location),
    streets: ids.map((id) => names.streets[id]!),
  }
}

// Recover which street each arm matched for the few Places shown. For equal matches,
// prefer the street already in the Location name.
function matchedOmission(ids: number[], match: number[][], omitted: number[]): number | undefined {
  let remaining = [...ids.filter((id) => !omitted.includes(id)), ...omitted]
  for (let arm = 0; arm < match.length; arm++) {
    const rest = match.slice(arm + 1)
    let best = NO_MATCH
    let matched: number | undefined
    for (const id of remaining) {
      const cost = match[arm]![id]!
      if (cost === NO_MATCH) continue
      const total =
        cost +
        (rest.length
          ? intersectionScore(
              remaining.filter((other) => other !== id),
              rest,
            )
          : 0)
      if (total < best) {
        best = total
        matched = id
      }
    }
    if (matched === undefined) return
    if (omitted.includes(matched)) return matched
    remaining = remaining.filter((id) => id !== matched)
  }
}

function point(index: SearchIndex, location: number): Point {
  return [index.crashes.longitudes[location]! / 1e6, index.crashes.latitudes[location]! / 1e6]
}

function distanceTo(bounds: Bounds, view?: Bounds | Point): number {
  if (!view) return 0
  const [west, south, east = west, north = south] = view
  const dx = Math.max(west - bounds[2], bounds[0] - east, 0)
  const dy = Math.max(south - bounds[3], bounds[1] - north, 0)
  return Math.hypot(dx * Math.cos((((south + north) / 2) * Math.PI) / 180), dy)
}

function intersectionScore(ids: number[], arms: number[][]): number {
  if (arms.length > ids.length) return NO_MATCH
  if (arms.length === 1) {
    let best = NO_MATCH
    for (const id of ids) best = Math.min(best, arms[0]![id]!)
    return best
  }
  let best = NO_MATCH
  for (const a of ids) {
    const left = arms[0]![a]!
    if (left === NO_MATCH) continue
    if (arms.length === 2) {
      for (const b of ids) {
        if (a !== b) best = Math.min(best, left + arms[1]![b]!)
      }
    } else {
      best = Math.min(
        best,
        left +
          intersectionScore(
            ids.filter((id) => id !== a),
            arms.slice(1),
          ),
      )
    }
  }
  return best
}

function streetScores(
  index: SearchIndex,
  words: string[],
  unfinished: boolean,
  costs: SearchCosts,
): number[] | undefined {
  const typed = streetWords(words)
  const key = typed.join(' ') + (unfinished ? '*' : '')
  if (costs.streets.has(key)) return costs.streets.get(key)

  const score = nameMatcher(index, typed, unfinished, costs)
  let anyMatch = false
  const scores = index.streetNames.map(([name, alias, normalized]) => {
    let cost = score(name)
    if (alias) cost = Math.min(cost, score(alias))
    // Prefer a listed street over a generated alias before breaking ties by view or Crashes.
    if (normalized) cost = Math.min(cost, score(normalized) + QUALITY_UNIT)
    if (name.at(-1) === 'bridge') cost = Math.min(cost, leadingNameScore(typed, name, unfinished))
    if (cost < NO_MATCH) anyMatch = true
    return cost
  })
  const matched = anyMatch ? scores : undefined
  costs.streets.set(key, matched)
  return matched
}

function leadingNameScore(typed: string[], name: string[], unfinished: boolean): number {
  if (name.length < typed.length) return NO_MATCH
  for (let i = 0; i < typed.length; i++) {
    if (typed[i] === name[i]) continue
    return unfinished && i === typed.length - 1 && isWordPrefix(typed[i]!, name[i]!)
      ? 100 * QUALITY_UNIT + name.length - typed.length
      : NO_MATCH
  }
  return name.length - typed.length
}

function nameMatcher(
  index: SearchIndex,
  words: string[],
  unfinished: boolean,
  costs: SearchCosts,
): (name: string[]) => number {
  if (!words.length) return () => NO_MATCH
  const matches = words.map((typed, i) => {
    const prefix = unfinished && i === words.length - 1
    const key = typed + (prefix ? '*' : '') + (words.length === 1 ? '?' : '')
    let found = costs.words.get(key)
    if (found) return found

    found = new Map()
    if (index.words.has(typed)) found.set(typed, 0)
    if (typed.length >= 3 && /^\p{L}+$/u.test(typed)) {
      for (let length = typed.length - 2; length <= typed.length + 2; length++) {
        for (const word of index.typoWordsByLength[length] ?? []) {
          if (word === typed) continue
          const cost = typoCost(typed, word)
          if (cost !== undefined) found.set(word, cost)
        }
      }
      if (words.length > 1) {
        for (const [type, cost] of typeTypos(typed)) {
          if (index.words.has(type)) found.set(type, cost)
        }
      }
    }
    if (prefix) {
      for (const word of index.words) {
        if (
          word === typed ||
          (words.length === 1 && !typed.startsWith(':') && word.startsWith(':'))
        )
          continue
        if (isWordPrefix(typed, word)) found.set(word, 100)
      }
    }
    costs.words.set(key, found)
    return found
  })

  if (matches.some((match) => !match.size)) return () => NO_MATCH

  // A word in a name can only account for one of the visitor's words.
  const used: boolean[] = []
  function match(name: string[], i: number): number {
    if (i === matches.length) {
      let extra = 0
      for (const [j, word] of name.entries()) {
        if (!used[j]) extra += word.startsWith(':') ? 1 : QUALITY_UNIT
      }
      return extra
    }
    let best = NO_MATCH
    for (let j = 0; j < name.length; j++) {
      const cost = matches[i]!.get(name[j]!)
      if (cost === undefined || used[j]) continue
      used[j] = true
      best = Math.min(best, cost * QUALITY_UNIT + match(name, i + 1))
      used[j] = false
    }
    return best
  }
  return (name) => (name.length < matches.length ? NO_MATCH : match(name, 0))
}
