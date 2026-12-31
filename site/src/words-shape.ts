// Every message words.toml must have, with what the site fills into each.
// `[link]` stands for one `[words](https://…)` link.

const PLAIN = [] as const
const paragraph = { lead: PLAIN, text: PLAIN }
const locationHighlight = { line: ['location', 'crashes'], title: PLAIN } as const
const share = { line: ['crashes', 'whole'], title: PLAIN } as const

const SHAPE = {
  about: {
    credits: {
      analytics: PLAIN,
      author: ['[link]', '[link]'],
      background_map: ['[link]'],
      disclaimer: PLAIN,
      heading: PLAIN,
      licence: ['[link]'],
    },
    heading: PLAIN,
    missing: {
      coverage: {
        after: PLAIN,
        no_share: PLAIN,
        region_column: PLAIN,
        share_column: PLAIN,
        text: PLAIN,
      },
      heading: PLAIN,
      no_location: { lead: PLAIN, text: ['crashes', 'unlocated', 'share'] },
      parking: paragraph,
    },
    reading: {
      approximate: paragraph,
      changes: paragraph,
      danger: paragraph,
      heading: PLAIN,
      pandemic: { lead: PLAIN, text: ['share', 'last_year'] },
      severity: paragraph,
    },
    source: { heading: PLAIN, text: ['[link]', 'first_year', 'last_year', 'date'] },
    title: PLAIN,
  },
  errors: {
    background_map: PLAIN,
    crashes: PLAIN,
    no_webgl: PLAIN,
    place_names: PLAIN,
    retry: PLAIN,
  },
  filters: {
    active: ['count'],
    button: PLAIN,
    casualty_note: PLAIN,
    casualty_only: PLAIN,
    include_parking: PLAIN,
    involved: PLAIN,
    involvement: {
      animal: PLAIN,
      cyclist: PLAIN,
      'heavy-vehicle': PLAIN,
      motorcycle: PLAIN,
      pedestrian: PLAIN,
    },
    reset: PLAIN,
    time: {
      afternoon: { hours: PLAIN, name: PLAIN },
      evening: { hours: PLAIN, name: PLAIN },
      morning: { hours: PLAIN, name: PLAIN },
      overnight: { hours: PLAIN, name: PLAIN },
    },
    times: PLAIN,
    type: {
      'head-on': PLAIN,
      other: PLAIN,
      'rear-end': PLAIN,
      'side-impact': PLAIN,
      sideswipe: PLAIN,
      'single-vehicle': PLAIN,
      'single-vehicle-note': PLAIN,
      unclear: PLAIN,
    },
    types: PLAIN,
    years: PLAIN,
  },
  highlights: {
    'animal-crashes-at-night': share,
    'cyclist-crashes': { line: ['crashes'], title: PLAIN },
    'most-crashes-bc': locationHighlight,
    'most-crashes-vancouver': locationHighlight,
    'most-pedestrian-crashes': locationHighlight,
    note: PLAIN,
    'overnight-single-vehicle': share,
  },
  loading: { crashes: PLAIN },
  location: {
    close: PLAIN,
    failed: PLAIN,
    here: PLAIN,
    messages: PLAIN,
    outside_bc: PLAIN,
    use: PLAIN,
    waiting: PLAIN,
  },
  location_names: {
    and: ['first', 'second'],
    and_three: ['first', 'second', 'third'],
    at: ['first', 'second'],
    block_range: ['first', 'last', 'street'],
    block_single: ['first', 'street'],
    features: {
      access_road: PLAIN,
      bus_lane: PLAIN,
      cemetery_access: PLAIN,
      emergency_lane: PLAIN,
      fire_lane: PLAIN,
      highway_ramp: PLAIN,
      hospital_access: PLAIN,
      industrial_access: PLAIN,
      institutional_access: PLAIN,
      mall_access: PLAIN,
      park_access: PLAIN,
      parking_access: PLAIN,
      parking_lot: PLAIN,
      private_driveway: PLAIN,
      ramp: PLAIN,
      scale_access: PLAIN,
      turning_lane: PLAIN,
      unnamed_lane: PLAIN,
      unsigned: PLAIN,
      utility_access: PLAIN,
    },
    highway: ['number'],
    highways: ['first', 'second'],
  },
  map: {
    about: PLAIN,
    across: ['count'],
    attribution: ['[link]'],
    columns: PLAIN,
    count: ['count', 'first_year', 'last_year'],
    credit: PLAIN,
    details: {
      and: ['others', 'last'],
      approximate: PLAIN,
      close: PLAIN,
      count: ['count', 'first_year', 'last_year'],
      danger: PLAIN,
      few: ['count', 'years'],
      filtered: ['count'],
      filtered_one: ['count'],
      filtered_years: ['line', 'years'],
      heard: ['name', 'municipality', 'line'],
      hidden: ['count'],
      hidden_one: ['count'],
      loading: PLAIN,
      more: ['count'],
      one: ['count', 'years'],
      separator: PLAIN,
      show: PLAIN,
      show_one: PLAIN,
    },
    filtered: ['count'],
    filtered_one: ['count'],
    flat: PLAIN,
    fold: PLAIN,
    graph: {
      excluded: ['value'],
      months: PLAIN,
      pandemic: PLAIN,
      period: PLAIN,
      title: PLAIN,
      value: ['count', 'period'],
      years: PLAIN,
    },
    key: { highest: ['count'], number: ['count'], title: PLAIN },
    north: PLAIN,
    one: ['count', 'first_year', 'last_year'],
    open: PLAIN,
    outside: PLAIN,
    parking: PLAIN,
    phone_credit: PLAIN,
    ranked: {
      loading: PLAIN,
      row: ['name', 'municipality', 'count'],
      row_one: ['name', 'municipality'],
      tied: ['count', 'crashes'],
      tied_one: ['crashes'],
      tied_one_single: PLAIN,
      tied_single: ['count'],
      title: PLAIN,
    },
    resize: PLAIN,
    separator: PLAIN,
    sheet: PLAIN,
    title: PLAIN,
    use_dark: PLAIN,
    use_light: PLAIN,
    view: PLAIN,
  },
  municipality_rank: {
    first: ['municipality'],
    later: ['place'],
    matching: ['rank'],
    nth: ['place', 'municipality'],
    second: PLAIN,
    sentence: ['rank'],
    third: PLAIN,
    tied_first: ['municipality'],
    tied_nth: ['place', 'municipality'],
  },
  not_found: { text: PLAIN, title: PLAIN },
  search: {
    also_street: ['municipality', 'street'],
    clear: PLAIN,
    either: PLAIN,
    exclusion: PLAIN,
    ignoring: ['words'],
    loading: PLAIN,
    most: PLAIN,
    most_filtered: ['filters'],
    municipality: PLAIN,
    nearest: ['block'],
    no_match: PLAIN,
    outside_city: ['city'],
    postal_code: PLAIN,
    prompt: PLAIN,
    province: PLAIN,
    range: ['first', 'last'],
    result: PLAIN,
    results: ['count'],
    street: PLAIN,
    suggestions: PLAIN,
    where: ['what', 'place'],
    whole_street: ['street'],
  },
  share: {
    across: ['crashes'],
    button: PLAIN,
    copied: PLAIN,
    copy: PLAIN,
    copy_failed: PLAIN,
    copy_link: PLAIN,
    filters: ['filters'],
    in_years: ['line', 'years'],
    invite: PLAIN,
    link_copied: PLAIN,
    location: PLAIN,
    many: ['count'],
    named_filter: ['filter'],
    on_map: ['crashes'],
    one: ['count'],
    parking: PLAIN,
    place: ['name', 'municipality'],
    range: ['line', 'first_year', 'last_year'],
    site: PLAIN,
    view: PLAIN,
    with_filters: ['line', 'filters'],
  },
  site: { name: PLAIN, open_map: PLAIN, preview_alt: PLAIN, tagline: PLAIN },
  standout: {
    fact: ['count', 'total', 'what', 'share', 'other', 'municipality'],
    facts: {
      afternoon: PLAIN,
      animal: PLAIN,
      casualty: PLAIN,
      cyclist: PLAIN,
      evening: PLAIN,
      'head-on': PLAIN,
      'heavy-vehicle': PLAIN,
      morning: PLAIN,
      motorcycle: PLAIN,
      overnight: PLAIN,
      pedestrian: PLAIN,
      'rear-end': PLAIN,
      'side-impact': PLAIN,
      sideswipe: PLAIN,
      'single-vehicle': PLAIN,
    },
    under_one: PLAIN,
  },
} as const

export type Words = WordsOf<typeof SHAPE>

type WordsOf<T> = {
  readonly [K in keyof T]: T[K] extends readonly string[] ? string : WordsOf<T[K]>
}

interface Shape {
  readonly [key: string]: readonly string[] | Shape
}

export const LINK = /\[([^[\]]+)\]\((https:\/\/[^\s()]+)\)/g

/** The words, or every mistake in them at once. */
export function checkWords(words: unknown): Words {
  const mistakes = check(words, SHAPE, '')
  if (mistakes.length) throw new Error(`words.toml needs fixing:\n  ${mistakes.join('\n  ')}`)
  return words as Words
}

/** Puts each value where its `{name}` is. */
export function fill(text: string, values: Record<string, number | string>): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = values[name]
    if (value === undefined) throw new Error(`Nothing to put in {${name}}: ${text}`)
    return String(value)
  })
}

function check(value: unknown, shape: Shape, path: string): string[] {
  if (typeof value !== 'object' || value === null) return [`[${path}] is missing.`]
  const found = value as Record<string, unknown>
  const mistakes = Object.keys(found)
    .filter((key) => !Object.hasOwn(shape, key))
    .map((key) => `${join(path, key)} isn’t a message the site has.`)

  for (const [key, expected] of Object.entries(shape)) {
    const name = join(path, key)
    if (Array.isArray(expected)) {
      mistakes.push(...checkText(found[key], expected, name))
    } else {
      mistakes.push(...check(found[key], expected as Shape, name))
    }
  }
  return mistakes
}

function checkText(text: unknown, expected: readonly string[], name: string): string[] {
  if (typeof text !== 'string' || !text.trim()) return [`${name} is missing.`]
  const links = [...text.matchAll(LINK)].length
  const rest = text.replace(LINK, '$1 $2')
  const used = [...rest.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!)
  const wanted = expected.filter((item) => item !== '[link]')
  const mistakes = [
    ...used.filter((item) => !wanted.includes(item)).map((item) => `can’t fill in {${item}}.`),
    ...wanted.filter((item) => !used.includes(item)).map((item) => `has lost its {${item}}.`),
  ]
  if (/[{}]/.test(rest.replace(/\{\w+\}/g, ''))) mistakes.push('has a stray { or }.')
  if (links !== expected.length - wanted.length || /[[\]]/.test(rest)) {
    mistakes.push(`needs ${expected.length - wanted.length} [words](https://…) link(s).`)
  }
  return mistakes.map((mistake) => `${name} ${mistake}`)
}

function join(path: string, key: string): string {
  return path ? `${path}.${key}` : key
}
