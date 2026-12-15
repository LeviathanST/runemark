# Brief format

| Field | Content |
|---|---|
| `task` | One sentence: what to do. |
| `why` | One sentence: the problem it solves. |
| `context` | Paths, issue, PR, prior decisions to read. |
| `out` | What this run deliberately does not do. |
| `open` | Questions the human must answer before or during the run. |
| `verify` | List of `V1`, `V2` items, each with group `agent` or `human`, a desired end state, and evidence. |

A verify item is not a command. Write the state after the work: "login rejects an expired token", evidence: `AuthTest#expired`. The command is evidence, not the goal.
