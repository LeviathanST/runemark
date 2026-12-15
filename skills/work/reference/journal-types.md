# Journal types

| Type | Record when | Required |
|---|---|---|
| `decision` | You chose one path over another and the loser is not obvious from the diff | decision, why, rejected |
| `correction` | The human changed your direction | decision, why |
| `constraint` | You found a non-obvious limit: old data, invariant, library restriction | decision, why |
| `dead_end` | You tried a path and it failed for a specific reason | decision, why |

Do not record progress, raw logs, or choices the diff already makes obvious. One entry per decision. Keep it under 30 lines; the full log stays in the transcript.
