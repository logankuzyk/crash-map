import type { BlockRange } from './names'
import type { Bounds, Point, SearchIndex, Street } from './search-index'
import { isWordPrefix, nameWords, streetWords, typeTypos, typoCost } from './search-words'

export type Place =
  | {
      address: 'exact' | 'nearest'
      block: BlockRange
      kind: 'block'
      location: number
      municipality: string
      streets: [string]
    }
  | {
      address?: 'whole-street'
      bounds: Bounds
      kind: 'street'
      municipality: string
      streets: [string]
    }
  | { bounds: Bounds; kind: 'municipality'; municipality: string }
  | { kind: 'intersection' | 'named'; location: number; municipality: string; streets: string[] }

export type PlaceSearch =
  | { kind: 'empty' | 'postal-code' }
  | { kind: 'matches'; outsideMunicipality?: true; places: Place[] }
  | { kind: 'no-match'; message: string }

const SUGGESTIONS = 8
const NO_MATCH = Infinity
// Extra street types and directions are kept below one unit of match quality.
const QUALITY_UNIT = 100
const NO_PLACE: PlaceSearch = {
  kind: 'no-match',
  message:
    "No match. Either no mapped crashes were reported there, or it's spelled differently. Try a nearby intersection.",
}

export function searchPlaces(index: SearchIndex, text: string, view?: Bounds | Point): PlaceSearch {
  const words = nameWords(text)
  if (!words.length) return { kind: 'empty' }
  if (/\b[a-z]\d[a-z][ -]?\d[a-z]\d\b/i.test(text) || /^\s*[a-z]\d[a-z]\s*$/i.test(text)) {
    return { kind: 'postal-code' }
  }

  const costs: WordCosts = new Map()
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

type WordCosts = Map<string, Map<string, number>>

function findQualifiedPlaces(
  index: SearchIndex,
  text: string,
  municipalities: Set<number> | undefined,
  costs: WordCosts,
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
  return findPlaces(index, text, undefined, costs, view, nearby)
}

function findPlaces(
  index: SearchIndex,
  text: string,
  municipalities: Set<number> | undefined,
  costs: WordCosts,
  view: Bounds | Point | undefined,
  nearby?: Bounds[],
): PlaceSearch {
  const words = nameWords(text)
  if (!words.length || municipalities?.size === 0) return NO_PLACE

  const unfinished = isUnfinished(text)
  const direct = streetScores(index, words, unfinished, costs)
  const arms = text.split(/[&/]|\b(?:and|at)\b/i).map(nameWords)
  const crossings =
    arms.length > 1
      ? [
          arms
            .filter((arm) => arm.length)
            .map((arm, i) => streetScores(index, arm, unfinished && i === arms.length - 1, costs)),
        ]
      : words
          .slice(1)
          .map((_, i) => [
            streetScores(index, words.slice(0, i + 1), false, costs),
            streetScores(index, words.slice(i + 1), unfinished, costs),
          ])

  const number = arms.length === 1 && words.length > 1 ? /^\s*(\d+)(?=\s)/.exec(text) : null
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

  const namedStreets = new Map<number, Set<number>>()
  for (const location of index.namedLocations) {
    const municipality = index.names.municipalityId[location]!
    if (!allowed(municipality)) continue
    const id = index.names.streetIds[location]![0]!
    const score = direct[id]!
    if (score < NO_MATCH) {
      const inMunicipalities = namedStreets.get(id) ?? new Set<number>()
      inMunicipalities.add(municipality)
      namedStreets.set(id, inMunicipalities)
      ranked.push(atLocation(index, location, score, () => locationPlace(index, location, 'named')))
    }
  }

  for (const street of index.streets) {
    if (!allowed(street.municipalityId)) continue
    const score = direct[street.streetId]!
    const address = addresses?.[street.streetId] ?? NO_MATCH
    if (score < NO_MATCH && index.searchableStreets[street.streetId]) {
      // With a view, favor opening a named Location over fitting the same street nearby.
      const named = namedStreets.get(street.streetId)
      const alsoNamed = view ? named?.has(street.municipalityId) : !!named
      ranked.push({ ...fitStreet(index, street, score), alsoNamed })
    }
    if (address < NO_MATCH && score >= QUALITY_UNIT) {
      const block = findBlock(index, street, houseNumber!, address)
      if (block) ranked.push(block)
    }
  }

  for (const location of index.intersections) {
    if (!allowed(index.names.municipalityId[location]!)) continue
    const ids = index.names.streetIds[location]!
    let score = NO_MATCH
    for (const crossing of crossings) {
      if (crossing.length) score = Math.min(score, intersectionScore(ids, crossing))
    }
    if (arms.length === 1) {
      // A street match is more specific than an Intersection with only one of its arms typed.
      for (const id of ids) {
        if (index.searchableStreets[id]) score = Math.min(score, direct[id]! + 10 * QUALITY_UNIT)
      }
    }
    if (score < NO_MATCH) {
      ranked.push(
        atLocation(index, location, score, () => locationPlace(index, location, 'intersection')),
      )
    }
  }
  return suggestions(ranked, view, nearby)
}

function isUnfinished(text: string): boolean {
  return /[\p{L}\p{M}\d'’]$/u.test(text)
}

function matchMunicipalities(
  index: SearchIndex,
  words: string[],
  unfinished: boolean,
  costs: WordCosts,
): Set<number> {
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
      if (offset + i === words.length - 1 && isUnfinished(text) && word.startsWith(typed)) {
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
): Place {
  const { names } = index
  return {
    kind,
    location,
    municipality: names.municipalities[names.municipalityId[location]!]!,
    streets: names.streetIds[location]!.map((id) => names.streets[id]!),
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
  costs: WordCosts,
): number[] {
  const score = nameMatcher(index, streetWords(words), unfinished, costs)
  return index.streetNames.map(([name, alias]) => {
    const cost = score(name)
    return alias ? Math.min(cost, score(alias)) : cost
  })
}

function nameMatcher(
  index: SearchIndex,
  words: string[],
  unfinished: boolean,
  costs: WordCosts,
): (name: string[]) => number {
  if (!words.length) return () => NO_MATCH
  const matches = words.map((typed, i) => {
    const prefix = unfinished && i === words.length - 1
    const key = prefix ? typed + (words.length === 1 ? '?' : '*') : typed
    let found = costs.get(key)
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
    costs.set(key, found)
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
