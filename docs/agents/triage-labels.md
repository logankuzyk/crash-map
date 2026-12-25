# Triage Labels

The skills speak in terms of five canonical triage roles. This repo tracks them as the `Triage` select property on the Agent Tasks Notion database (see `issue-tracker.md`), using the canonical names as-is.

| Canonical role    | Value of `Triage` | Meaning                                  |
| ----------------- | ----------------- | ---------------------------------------- |
| `needs-triage`    | `needs-triage`    | Maintainer needs to evaluate this issue  |
| `needs-info`      | `needs-info`      | Waiting on reporter for more information |
| `ready-for-agent` | `ready-for-agent` | Fully specified, ready for an AFK agent  |
| `ready-for-human` | `ready-for-human` | Requires human implementation            |
| `wontfix`         | `wontfix`         | Will not be actioned                     |

The two category roles (`bug` / `enhancement`) map the same way, onto the separate `Category` select property.
