# Crash map

An explorable map of crashes reported in British Columbia. In planning: the site isn't built yet, but the data import is.

## Data

The crashes come from [ICBC Reported Crashes](https://public.tableau.com/app/profile/icbc/viz/ICBCReportedCrashes/ICBCReportedCrashes), which ICBC updates about once a year. With [uv](https://docs.astral.sh/uv/) installed:

```bash
uv run import-crashes
```

This downloads ICBC's workbook, keeps an untouched copy, and exports the crash table as a gzipped CSV. Both go in `../crash-map-data/editions/<years>_<date>/`, outside the repo; set `CRASH_MAP_DATA` to use another folder. It stops if ICBC's columns have changed, or if the counts differ from the ones recorded for that edition. To export a kept copy again, run `uv run import-crashes --workbook <path>`.

[docs/crash-table.md](docs/crash-table.md) describes the columns.

Run `uv run build-site-data` to build the files the site loads from the newest kept Edition. See [docs/site-data.md](docs/site-data.md) for the formats.

Build the tiles behind the Crashes with `uv run build-background-map`. See [docs/background-map.md](docs/background-map.md).

When ICBC publishes a new Edition, follow [docs/yearly-update.md](docs/yearly-update.md).

## Browser tests

`npm run test:browser` takes the main journeys through a production build of the made-up fixture, in your installed Google Chrome.

## Publishing

`npm run draft-release` drafts a GitHub release of what has been merged since the last one. `npm run publish-site` builds a release from the real data and, once you agree, puts it on Cloudflare. Only Logan runs them; merging alone changes nothing live. See [docs/publishing.md](docs/publishing.md).

## Words

Every word a visitor can read is in [words.toml](words.toml), grouped by where it appears. Some are for screens that aren't built yet. To change a sentence, edit it there and build the site again. The Highlights and the note under them are built into the data, so after changing those also run `uv run build-site-data`.

`npm test` and `npm run build` fail on a missing message or a mistyped `{name}`.

## Credit

Contains information licensed under ICBC's [Open Data Licence](https://www.icbc.com/policies/open-data-licence).
This project is not affiliated with or endorsed by ICBC.
