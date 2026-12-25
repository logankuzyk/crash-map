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

function pandemicComparison({ defaultView, lastYear, years }: Edition) {
  const pandemicIndex = years.indexOf(2021)
  if (pandemicIndex === -1 || lastYear === 2021) return null

  const pandemicCount = defaultView.crashesByYear[pandemicIndex]
  const lastCount = defaultView.crashesByYear[years.indexOf(lastYear)]
  if (pandemicCount === undefined || lastCount === undefined || pandemicCount >= lastCount) {
    throw new Error(`About page: 2021 must have fewer default-view crashes than ${lastYear}.`)
  }

  return (
    <p>
      <strong>2021 may be different.</strong> ICBC says the pandemic may have affected that year’s
      numbers. The opening view has {percent.format((lastCount - pandemicCount) / lastCount)} fewer
      crashes in 2021 than in {lastYear}.
    </p>
  )
}

export function About({ edition, tagline }: { edition: Edition; tagline: string }) {
  const { coverage, crashes, firstYear, lastYear, recordedDate, unlocatedCrashes } = edition

  return (
    <main>
      <h1>About BC Crash Map</h1>
      <p>{tagline}</p>

      <h2>Where the data comes from</h2>
      <p>
        The crashes come from{' '}
        <a href="https://public.tableau.com/app/profile/icbc/viz/ICBCReportedCrashes/ICBCReportedCrashes">
          ICBC Reported Crashes
        </a>
        , which ICBC publishes about once a year. This edition covers {firstYear} to {lastYear}, as
        recorded on {date.format(new Date(recordedDate))}. ICBC gathers it from reports by drivers,
        vehicle owners, pedestrians and cyclists. If nobody reported a crash to ICBC, it isn’t here.
      </p>

      <h2>What isn’t on the map</h2>
      <p>
        <strong>Crashes with no location.</strong> ICBC only gives a location when it has enough
        information. Of the {count.format(crashes)} crashes in the data,{' '}
        {count.format(unlocatedCrashes)} ({percent.format(unlocatedCrashes / crashes)}) have none,
        so the map can’t show them.
      </p>
      <p>
        Coverage is thinner outside the Lower Mainland. With parking lot and parked vehicle crashes
        left out, as they are when you open the map, this is the share it can show:
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Region</th>
            <th scope="col">On the map</th>
          </tr>
        </thead>
        <tbody>
          {coverage.map(({ crashes, located, region }) => (
            <tr key={region}>
              <th scope="row">{region}</th>
              <td>{crashes === 0 ? '—' : percent.format(located / crashes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>A quiet-looking area may just be missing locations.</p>
      <p>
        <strong>Parking lots and parked vehicles.</strong> These crashes are hidden at first. You
        can turn them on in the filters.
      </p>

      <h2>How to read it</h2>
      <p>
        <strong>Locations are approximate.</strong> ICBC pins crashes to an intersection or a
        stretch of road, not the exact spot.
      </p>
      <p>
        <strong>More crashes doesn’t mean more dangerous.</strong> The data doesn’t say how much
        traffic passes through. A busy intersection can have more crashes than a quiet one and still
        be safer for each person using it.
      </p>
      <p>
        <strong>“Injury or death” is one group.</strong> ICBC’s data doesn’t separate the two.
      </p>
      {pandemicComparison(edition)}
      <p>
        <strong>Numbers can change.</strong> ICBC corrects its data and adds late reports, so a new
        edition can change earlier years.
      </p>

      <h2>Credits</h2>
      <p>
        Contains information licensed under{' '}
        <a href="https://www.icbc.com/policies/open-data-licence">ICBC's Open Data Licence</a>.
      </p>
      <p>
        This site is not affiliated with or endorsed by ICBC. All analysis, inferences, opinions,
        and conclusions drawn in this website are those of the authors, and do not reflect the
        opinions, position or policies of ICBC.
      </p>
      <p>
        Background map © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>{' '}
        contributors.
      </p>
      <p>
        Made by <a href="https://logankuzyk.com">Logan Kuzyk</a>. Found a mistake?{' '}
        <a href="https://github.com/logankuzyk/crash-map/issues">Report it on GitHub</a>.
      </p>
      {/* Ship the cookies paragraph once Logan checks that Cloudflare's Bot Fight Mode
          (which sets a cookie) is off and the visit counter is on. */}
    </main>
  )
}
