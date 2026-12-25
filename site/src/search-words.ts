// Use the spellings ICBC uses for street types, including the less common endings.
const STREET_TYPES = [
  'st street',
  'ave av avenue',
  'rd road',
  'dr drive',
  'hwy highway',
  'blvd boulevard',
  'cres cr crescent',
  'crt ct court',
  'pl place',
  'terr terrace',
  'pky pkwy parkway',
  'frtg frontage',
  'cir circle',
  'hts heights',
  'pk park',
  'sq square',
  'gdns gardens',
  'pt point',
  'conn connectr connector',
  'espl esplanade',
  'rte route',
  'exten extension',
  'divers diversion',
  'ctr centre center',
  'xing crossing',
  'fsr',
  'way',
  'ln lane',
  'trl trail',
  'cl close',
  'loop',
  'mews',
  'walk',
]
const DIRECTIONS = [
  'n north',
  'e east',
  's south',
  'w west',
  'ne northeast',
  'se southeast',
  'nw northwest',
  'sw southwest',
]
const ORDINALS = 'first second third fourth fifth sixth seventh eighth ninth tenth'.split(' ')

const types = abbreviations(STREET_TYPES)
const directions = abbreviations(DIRECTIONS)
const optionalWords = new Map(
  [...STREET_TYPES, ...DIRECTIONS].map((group) => {
    const words = group.split(' ')
    return [`:${words[0]}`, words]
  }),
)

const ADDRESS_SUFFIX =
  /(?:^|[\s,]+)([a-z]\d[a-z](?:[ -]?\d(?:[a-z]\d?)?)?|canada|b\.?c\.?|british\s+columbia)[\s,.]*$/i

export function prepareQuery(text: string): { postalCode: boolean; text: string } {
  let hadPostalCode = false
  // An address may end in several of these, in any order.
  for (let suffix = ADDRESS_SUFFIX.exec(text); suffix; suffix = ADDRESS_SUFFIX.exec(text)) {
    hadPostalCode ||= /^[a-z]\d/i.test(suffix[1]!)
    text = text.slice(0, suffix.index)
  }
  if (hadPostalCode && !text.trim()) return { postalCode: true, text: '' }

  // The unit in "201-1234 Main St", "#201 1234 Main St" and "Suite 201, 1234 Main St".
  text = text.replace(
    /^\s*(?:(?:#|(?:suite|unit|apt)\b\.?)\s*\w+[\s,–-]+|\d+\s*[-–]\s*)(?=\d+[a-z]?\s)/i,
    '',
  )
  let words = 0
  for (const word of text.matchAll(/[\p{L}\d][\p{L}\p{M}\d'’ʼʻ]*/gu)) {
    if (words++ === 12) {
      text = text.slice(0, word.index)
      break
    }
  }
  return { postalCode: false, text }
}

/** Whether the last word may still be getting typed. */
export function isUnfinished(text: string): boolean {
  return /[\p{L}\p{M}\d'’]$/u.test(text)
}

export function nameWords(text: string): string[] {
  return (
    text
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/['’ʼʻ]/g, '')
      .match(/[\p{L}\d]+/gu) ?? []
  ).map((word) => {
    const ordinal = ORDINALS.indexOf(word)
    return ordinal === -1 ? word.replace(/^(\d+)(st|nd|rd|th)$/, '$1') : String(ordinal + 1)
  })
}

export function streetWords(words: string[]): string[] {
  if (words.length < 2) return words
  const initials = words.slice(0, 3)
  if (initials.length === 3 && initials.every((word) => /^[a-z]$/.test(word))) {
    words = [initials.join(''), ...words.slice(3)]
    if (words.length === 1) return words
  }

  const first = words[0]!
  const last = words.length - 1
  const leading = direction(words, 0, 1)
  const trailing = direction(words, last, -1)
  let typeAt = last
  if (trailing && types.has(words[last + trailing.step]!)) typeAt += trailing.step
  if (types.get(first) === 'hwy' && /^\d/.test(words[1]!)) typeAt = 0

  const type = types.get(words[typeAt]!)
  const compass = leading ?? trailing
  const directionAt = leading ? 0 : last
  const result = words.slice()
  if (type) result[typeAt] = `:${type}`
  if (first === 'st' && typeAt !== 0) result[0] = 'saint'
  if (first === 'number' && /^\d+$/.test(words[1]!)) result[0] = 'no'
  // In East Ave, East is the street name. In East 28th Ave, it is a direction.
  if (compass && words.length - Math.abs(compass.step) > Number(!!type)) {
    if (compass.step === -2) result.splice(directionAt - 1, 2, `:${compass.value}`)
    else if (compass.step === 2) result.splice(directionAt, 2, `:${compass.value}`)
    else result[directionAt] = `:${compass.value}`
  }
  return result
}

export function isStreet(name: string): boolean {
  return !/^(?:un(?:named|signed|known)(?:\s|$)|(?:turning|bus|fire|emergency) lane$|parking lot$|(?:access|private) (?:rd|road)$)|\b(?:access|driveway|(?:on|off)[ -]?ramp|onrp|off?rp|ramp)$/i.test(
    name,
  )
}

/** A word as street names hold it, so "drive" is ":dr". Markers for types start with a colon. */
export function streetWord(word: string): string {
  return streetWords(['x', word])[1]!
}

export function isWordPrefix(typed: string, word: string): boolean {
  const spellings = optionalWords.get(word)
  return spellings
    ? spellings.some((spelling) => spelling.startsWith(typed.replace(/^:/, '')))
    : word.startsWith(typed)
}

export function typoCost(typed: string, word: string): number | undefined {
  if (withinEdits(typed, word, 1)) return 10_000
  if (word.length >= 8 && withinEdits(typed, word, 2)) return 20_000
}

export function* typeTypos(typed: string): Iterable<[string, number]> {
  for (const [type, spellings] of optionalWords) {
    let best = Infinity
    for (const word of spellings) {
      if (word.length >= 4) best = Math.min(best, typoCost(typed, word) ?? Infinity)
    }
    if (best < Infinity) yield [type, best]
  }
}

function abbreviations(groups: string[]): Map<string, string> {
  return new Map(
    groups.flatMap((group) => {
      const words = group.split(' ')
      return words.map((word) => [word, words[0]!])
    }),
  )
}

function direction(words: string[], index: number, step: -1 | 1) {
  const word = directions.get(words[index]!)
  const next = directions.get(words[index + step]!)
  if (word && next) {
    const pair = step === 1 ? word + next : next + word
    if (/^[ns][ew]$/.test(pair)) return { step: step * 2, value: pair }
  }
  if (word) return { step, value: word }
}

// Skip the letters that agree, then try one substitution, omitted letter, extra letter or swap.
function withinEdits(a: string, b: string, budget: number, i = 0, j = 0): boolean {
  while (i < a.length && j < b.length && a[i] === b[j]) {
    i++
    j++
  }
  if (Math.abs(a.length - i - (b.length - j)) > budget) return false
  if (i === a.length || j === b.length) return true
  if (!budget) return false
  return (
    withinEdits(a, b, budget - 1, i + 1, j + 1) ||
    withinEdits(a, b, budget - 1, i + 1, j) ||
    withinEdits(a, b, budget - 1, i, j + 1) ||
    (a[i] === b[j + 1] && a[i + 1] === b[j] && withinEdits(a, b, budget - 1, i + 2, j + 2))
  )
}
