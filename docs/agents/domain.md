# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`CONTEXT.md`** at the repo root for the glossary.
- **Decisions** (the ADRs): the closed `research`, `prototype`, `grilling` and `task` tickets under the map in the **Agent Tasks** Notion database (see `docs/agents/issue-tracker.md`). Start with "Decisions so far" on the map, which has one line per closed ticket, then fetch the pages that touch the area you're about to work in. Each carries a `## Resolution` section; a still-open ticket is a question in progress.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag decision conflicts

If your output contradicts the Resolution of a closed ticket, surface it explicitly rather than silently overriding:

> _Contradicts the Resolution of "Which filters v1 has, and what each is called", but worth reopening because…_
