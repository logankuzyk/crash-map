# Issue tracker: Notion (Agent Tasks)

Tickets, feedback and decisions live in one Notion database: **Agent Tasks** (https://app.notion.com/p/26b90669f1b54af2bcfa8a2fe201988f). Other projects share it, so filter on `Repo` = `crash-map`. Use the Notion MCP tools for all operations; there is no CLI.

Data source: `collection://b75cc68b-f3ca-4f28-bb11-5961b0b61d9f`. Fetch it for the live schema (`notion-fetch`).

The map for v1 is **Map: Crash map v1** (https://app.notion.com/p/44156feeec928175abfce8ae48718451). Read it before any ticket.

## Schema

| Property                    | Type                  | Values / notes                                                                                                                           |
| --------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `Name`                      | title                 | —                                                                                                                                        |
| `userDefined:ID`            | auto-increment number | the ticket number, written `BOT-42`, and `bot-42` in branch names                                                                        |
| `Repo`                      | select                | `crash-map` for this repo                                                                                                                |
| `Status`                    | select                | `Not started`, `In progress`, `In review`, `Done`, `Archived` (decided against, or out of scope)                                         |
| `Type`                      | select                | `map`, `phase`, `research`, `prototype`, `grilling`, `task`, `build`: wayfinder's hierarchy levels, not a triage field                   |
| `Category`                  | select                | `bug`, `enhancement`: the triage category role                                                                                           |
| `Triage`                    | select                | `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`: the triage state role                                     |
| `Priority`                  | select                | `High`, `Normal`, `Low`                                                                                                                  |
| `Project`                   | relation              | the Crash map project                                                                                                                    |
| `Agent`                     | select                | `Claude`, `Codex`: which coding agent has it                                                                                             |
| `Thread`                    | text                  | the T3 Code thread working on it                                                                                                         |
| `Assignee`                  | person                | set when a session claims the ticket                                                                                                     |
| `PR`                        | text                  | the GitHub PR for this ticket, once one exists                                                                                           |
| `Parent item` / `Sub-items` | relation              | the map → ticket hierarchy                                                                                                               |
| `Blocked by` / `Blocking`   | relation              | dependency edges                                                                                                                         |

## Conventions

- **Resolve `BOT-42`**: query the data source for `"userDefined:ID" = 42` (`notion-query-data-sources`). SQL and rows queries share a small hourly limit, so prefer fetching a page you have the link to.
- **Create a ticket**: `notion-create-pages` with parent = the data source, setting `Name`, `Repo`, `Project`, `Priority`, `Triage`, and `Type: task` unless it's clearly a different type.
- **Read a ticket**: `notion-fetch` the page URL; use `include_discussions: true` to see comment threads, then `notion-get-comments` for full text.
- **Apply / change triage state or category**: `notion-update-page`, setting the `Triage` and/or `Category` select property.
- **Close**: set `Status: Done` (or `Archived` for a rejected enhancement) via `notion-update-page`.

## Pull requests as a triage surface

**PRs as a request surface: no.** This is a solo project, so GitHub PRs aren't triaged as tickets.

## When a skill says "publish to the issue tracker"

Create a row in the Agent Tasks data source (above).

## When a skill says "fetch the relevant ticket"

`notion-fetch` the ticket's page URL (or resolve its number first via the query above).

## Wayfinding operations

Used by `/wayfinder`.

- **Map**: the row with `Type: map` and `Repo: crash-map`.
- **Child ticket**: a sub-item of the map.
- **Blocking**: the `Blocked by` / `Blocking` relation properties (two-way).
- **Frontier query**: sub-items that are `Status: Not started`, have no `Assignee`, and whose every `Blocked by` row is `Done`.
- **Claim**: set `Assignee` and `Status: In progress` on the row (the session's first write).
- **Resolve**: add a `## Resolution` section to the ticket, set `Status: Done`, then add a line under "Decisions so far" on the map.
