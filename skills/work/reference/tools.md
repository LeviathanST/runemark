# Tools

| Tool | Use | Required input |
|---|---|---|
| `brief_list` | List briefs | none, optional `projectId` |
| `brief_get` | Read brief, verify, runs, journal | `briefId` |
| `brief_create` | Create a draft | `projectId`, `slug`, `task`, `why` |
| `brief_update` | Edit a brief | `briefId`, `patch`, `reason` when a run is active |
| `brief_submit` | Ask the human to review | `briefId` |
| `run_get` | Read a run and its sessions | `runId` |
| `run_list` | List runs of a brief | `briefId` |
| `journal_add` | Append a decision record | `briefId`, `runId`, `type`, `refs`, `decision`, `why`; `path:line` refs capture an excerpt, `path` refs read the whole file live |
| `journal_search` | Find decisions | `briefId` or `runId`, optional `ref`, `type` |
| `verify_update` | Move one verify item | `itemId`, `to`, optional `evidence`, `reason` |
| `wrap_request` | Close a run | `runId` |

`brief_submit` never approves. The human approves in the CLI or panel. No MCP tool opens a run; the human starts runs with `runemark open --brief <slug|id>` or `runemark run start <briefId>`.

All tools are limited to the bound session scope: briefing sessions can only work on the bound brief, and run sessions must pass the bound `briefId`/`runId`. Missing scope returns `binding_missing`; mismatched scope returns `binding_mismatch`, both `kind=needs_user`.
