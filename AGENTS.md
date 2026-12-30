# AGENTS.md

Notes for coding agents working on the crash map. Start with [README.md](README.md) for what it is. Read [CONTEXT.md](CONTEXT.md), the glossary, and use its terms in code, comments, docs and PRs.

## Working in this repo

- The data import is Python, run with `uv`, in `crash_import/` with tests in `tests/`. The site is Vite, React 19 and TypeScript in `site/`, built to static files in `dist/`, with its pages' words prerendered into the HTML; tests sit beside the code. `uv run build-site-data` makes the files it loads from a kept Edition, and [docs/site-data.md](docs/site-data.md) describes them.
- `scripts/` holds the release, publish and map upload commands, TypeScript that Node runs as it is.
- The site reads its data through the `@data` alias, from `crash-map-data/site` beside the main checkout unless `CRASH_MAP_SITE_DATA` names another folder. Tests, types and CI use the made-up fixture in `site/fixtures/data`; `npm run test:data` checks the counting against the real files, and only runs where they are.
- `uv run import-crashes` downloads ICBC's workbook, keeps a copy of the Edition and exports `crashes.csv.gz`; [docs/crash-table.md](docs/crash-table.md) describes the columns. Load that export in prototypes instead of downloading again. A row can stand for more than one Crash, so add up `TOTAL_CRASHES` and never count rows.
- A kept Edition is never changed or replaced, because ICBC overwrites the workbook each year. For a new one, compare the counts with ICBC's page, then record them in `CHECKED_COUNTS`, and the day ICBC recorded the data in `RECORDED_DATES` (both in `crash_import/edition.py`).
- Every word a visitor can read, including words only screen readers hear, goes in [words.toml](words.toml), never in a component. A new message also goes in `site/src/words-shape.ts`, which says what the site fills into it. Don't reword one without Logan's approval. Names from ICBC's data and the words search recognizes stay out.
- Define hex colours in `site/src/styles/tokens.css` for CSS and `site/src/map/colours.ts` for MapLibre and deck.gl. The HTML `theme-color`, `site/public/icon.svg` and tests can use literal hex colours.
- Interface behaviour comes from Vercel Labs' [UI SDK](https://github.com/vercel-labs/ui), `@ui-sdk/core` and `@ui-sdk/react`: the search box, filters, sliders, phone drawer and any other control around the map. Don't hand-roll what it has, and don't add another component library. It brings keyboard, focus, dismissal and drag behaviour; the look is ours. It doesn't draw the map. It is in beta, so pin exact versions (`npm install --save-exact`), keep both packages on the same one, and update on purpose. Use the `ui-sdk` skill in `.agents/skills/ui-sdk`; update it with `npx skills@latest add vercel-labs/ui --skill ui-sdk`, and read what changed before committing it.
- Before you finish, run `uv run ruff check`, `uv run ruff format --check`, `uv run mypy` and `uv run pytest` for the import, and `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build` and `npm run test:browser` for the rest. The browser tests (`site/browser/`) run the main journeys in the installed Google Chrome, on their own build of the fixture.
- Raw data never goes in git. It is kept outside the repo, in `crash-map-data` beside the main checkout, or wherever `CRASH_MAP_DATA` points. Every worktree uses the same folder.
- PR titles follow Conventional Commits (`feat:`, `fix:`, `chore:` …) and match the ticket's name.
- Branches and PRs: work for a phase lands on its phase branch, `phase/<n>-<name>` (for example `phase/1-first-version`), and reaches `main` only when the phase is done. A build ticket's branch is `bot-<ticket number>-<slug>`, and its PR targets the phase branch (`gh pr create --base phase/<n>-<name>`; `gh` picks `main` otherwise), or its parent's branch when stacked. PRs into a phase branch merge with a merge commit; stacked PRs merge bottom-up, parent before child. PRs into `main` are squashed.
- Fixes on `main` reach a phase branch through a sync PR, `chore: Merge main into phase/<n>-<name>`, from a branch like `sync/main-into-phase-<n>` that merges `origin/main` into the phase branch; a phase branch is never rebased.
- `main` and `phase/*` need a PR and green checks. The orchestrator merges into a phase branch once CI is green and a fresh review has nothing open. Only Logan merges into `main`, which is the release branch.
- Merging doesn't change the live site, because the crash data isn't in git. Releasing (`npm run draft-release`, then publishing the draft on GitHub) and publishing (`npm run publish-site`) are separate steps that only Logan takes: see [docs/publishing.md](docs/publishing.md). Don't tag or draft a release, log in to Cloudflare, deploy or upload.
- Stage files by name, never with `git add -A`. No secrets in git.
- "ICBC" stays out of the site's and repo's names, because the licence excludes ICBC's marks. Credit them on the page instead, and never suggest they endorse this.

## Agent skills

### Issue tracker

Tickets live in the **Agent Tasks** Notion database, not GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical label names, split across two Notion select properties (`Category`, `Triage`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` at the repo root for the glossary; decisions (ADRs) live as tickets in Agent Tasks. See `docs/agents/domain.md`.
