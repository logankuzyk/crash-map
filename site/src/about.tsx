import type { ReactNode } from 'react'

import { fill, LINK, type Words } from './words-shape.ts'

export interface Edition {
  coverage: { crashes: number; located: number; region: string }[]
  crashes: number
  defaultView: { crashesByYear: number[] }
  firstYear: number
  lastYear: number
  recordedDate: string
  unlocatedCrashes: number
  years: number[]
}

const count = new Intl.NumberFormat('en-CA')
const percent = new Intl.NumberFormat('en-CA', { style: 'percent' })
const date = new Intl.DateTimeFormat('en-CA', { dateStyle: 'long', timeZone: 'UTC' })

function pandemicComparison(
  { defaultView, lastYear, years }: Edition,
  { lead, text }: Words['about']['reading']['pandemic'],
) {
  const pandemicIndex = years.indexOf(2021)
  if (pandemicIndex === -1 || lastYear === 2021) return null

  const pandemicCount = defaultView.crashesByYear[pandemicIndex]
  const lastCount = defaultView.crashesByYear[years.indexOf(lastYear)]
  if (pandemicCount === undefined || lastCount === undefined || pandemicCount >= lastCount) {
    throw new Error(`About page: 2021 must have fewer default-view crashes than ${lastYear}.`)
  }

  const share = percent.format((lastCount - pandemicCount) / lastCount)
  return <Paragraph lead={lead} text={fill(text, { last_year: lastYear, share })} />
}

export function About({ edition, words }: { edition: Edition; words: Words }) {
  const { coverage, crashes, firstYear, lastYear, recordedDate, unlocatedCrashes } = edition
  const { credits, heading, missing, reading, source } = words.about

  return (
    <main>
      <h1>{heading}</h1>
      <p>{words.site.tagline}</p>

      <h2>{source.heading}</h2>
      <p>
        {linked(
          fill(source.text, {
            date: date.format(new Date(recordedDate)),
            first_year: firstYear,
            last_year: lastYear,
          }),
        )}
      </p>

      <h2>{missing.heading}</h2>
      <Paragraph
        lead={missing.no_location.lead}
        text={fill(missing.no_location.text, {
          crashes: count.format(crashes),
          share: percent.format(unlocatedCrashes / crashes),
          unlocated: count.format(unlocatedCrashes),
        })}
      />
      <p>{missing.coverage.text}</p>
      <table>
        <thead>
          <tr>
            <th scope="col">{missing.coverage.region_column}</th>
            <th scope="col">{missing.coverage.share_column}</th>
          </tr>
        </thead>
        <tbody>
          {coverage.map(({ crashes, located, region }) => (
            <tr key={region}>
              <th scope="row">{region}</th>
              <td>
                {crashes === 0 ? missing.coverage.no_share : percent.format(located / crashes)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>{missing.coverage.after}</p>
      <Paragraph {...missing.parking} />

      <h2>{reading.heading}</h2>
      <Paragraph {...reading.approximate} />
      <Paragraph {...reading.danger} />
      <Paragraph {...reading.severity} />
      {pandemicComparison(edition, reading.pandemic)}
      <Paragraph {...reading.changes} />

      <h2>{credits.heading}</h2>
      <p>{linked(credits.licence)}</p>
      <p>{credits.disclaimer}</p>
      <p>{linked(credits.background_map)}</p>
      <p>{linked(credits.author)}</p>
      {/* Ship the cookies paragraph once Logan checks that Cloudflare's Bot Fight Mode
          (which sets a cookie) is off and the visit counter is on. */}
    </main>
  )
}

function Paragraph({ lead, text }: { lead: string; text: string }) {
  return (
    <p>
      <strong>{lead}</strong> {linked(text)}
    </p>
  )
}

/** The text with each `[words](address)` as a link. */
function linked(text: string): ReactNode[] {
  // Splitting on the link's two groups gives text, words, address, text, and so on.
  const parts = text.split(LINK)
  return parts.map((part, i) => {
    if (i % 3 === 0) return part
    if (i % 3 === 2) return null
    return (
      <a href={parts[i + 1]} key={i}>
        {part}
      </a>
    )
  })
}
