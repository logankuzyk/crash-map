# The yearly update

ICBC replaces its crash data about once a year. These are the steps from a new Edition to files ready to publish. Allow an hour or two, most of it checking. Steps marked **Logan** need Logan.

Do it soon after ICBC updates its page. ICBC overwrites the old workbook, so an Edition that isn't imported in time can't be downloaded later.

Before you start:

- Make a ticket and a branch, as [AGENTS.md](../AGENTS.md) describes.
- Have about 4 GB of disk free.
- Run `uv sync` and `npm ci`. The background map also needs `brew install pmtiles`.

## 1. Import the new Edition

```bash
uv run import-crashes
```

It downloads the workbook, keeps a copy in `../crash-map-data/editions/<years>_<date>/`, and exports the crash table. Make a backup of that folder: git doesn't hold it, and the kept workbook may be the only copy.

| If it stops because           | Do this                                                                                                                                                                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ICBC's columns have changed   | Read what the new columns mean in ICBC's notes, then update `COLUMNS` in `crash_import/crash_table.py` and [crash-table.md](crash-table.md). The workbook is already kept: finish with `uv run import-crashes --workbook <path>`. |
| The folder holds another copy | ICBC changed the data without changing its date. Keep both, and compare them before going on.                                                                                                                                     |
| It can't download             | Try again. If the address has moved, find the new one on [ICBC's Tableau page](https://public.tableau.com/app/profile/icbc/viz/ICBCReportedCrashes/ICBCReportedCrashes), and update `WORKBOOK_URL` in `crash_import/cli.py`.      |

"Already kept" means ICBC hasn't published a new Edition yet.

## 2. Check the counts (**Logan**)

Compare the total number of crashes it prints with the total on [ICBC's own page](https://public.tableau.com/app/profile/icbc/viz/ICBCReportedCrashes/ICBCReportedCrashes). If they match, record two things in `crash_import/edition.py`, under the Edition's folder name:

- the printed counts, in `CHECKED_COUNTS`
- the day ICBC recorded the data, in `RECORDED_DATES`. ICBC's notes on that page give it. It isn't the date in the folder's name.

## 3. Build the site's data

```bash
uv run build-site-data
```

It writes the files [site-data.md](site-data.md) describes to `../crash-map-data/site/`. When it stops, it leaves the last good files in place.

| If it stops because                 | Do this                                                                                                                                                                                                                                                                                         |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A Highlight is no longer true       | **Logan** approves new wording. Bring the message, which says what is true now. Then edit `HIGHLIGHTS` in `crash_import/highlights.py`. If the same place still leads and only its position moved, change its coordinates. If you replace a Highlight with another finding, give it a new `id`. |
| A value is unexpected               | ICBC used a new word, such as another crash configuration. **Logan** decides which filter choice it belongs to. Then add it in `crash_import/site_rows.py`.                                                                                                                                     |
| A file is over its size limit       | See what grew before raising the limit. Every visitor downloads the crash file.                                                                                                                                                                                                                 |
| The Edition has no recorded date    | Go back to step 2.                                                                                                                                                                                                                                                                              |
| Two Locations merge at six decimals | ICBC's positions have become finer than the file can hold. The format needs a decision: make a ticket.                                                                                                                                                                                          |

Read the new Highlights in `edition.json` even when nothing stopped, because their numbers have changed. Record the new totals in `CHECKED_SITE_TOTALS` in `crash_import/site_data.py`, so a later rebuild of this Edition is held to them.

## 4. Check the site's code against the new data

```bash
npm run test:data
```

The counts it expects belong to the last Edition, so it fails until you replace them in `site/src/real-data.data-test.ts`. Count the new figures from `crashes.csv.gz` with a separate script. Don't copy them from the site's own output, or the check proves nothing. Update the example counts in [crash-table.md](crash-table.md) too.

## 5. Rebuild the background map

```bash
uv run build-background-map
```

It cuts BC out of the newest OpenStreetMap build. It stops if the file is 512 MB or more, because Cloudflare wouldn't cache it; [background-map.md](background-map.md) says what is in the file. This step is separate from the crashes, so it can be skipped or done at another time.

## 6. Look at it

```bash
npm run build
npm run preview
```

- Open `/about` and read every number and date. The note about 2021 disappears by itself once the Edition no longer covers 2021. If the build stops because 2021 doesn't have fewer crashes than the last year, **Logan** decides what the page says instead.
- The site says "five years of crashes". Check that this is still true.
- Run the checks in [AGENTS.md](../AGENTS.md), and open the pull request.

## 7. Publish (**Logan**)

Nothing above changes the live site. The publishing steps will be written here with the launch.
