# Tools

| Tool | Use | Required input |
|---|---|---|
| `brief_list` | List briefs | none, optional `projectId` |
| `brief_get` | Read brief, verify, runs, journal | `briefId` |
| `brief_create` | Create a draft | `projectId`, `slug`, `task`, `why` |
| `brief_update` | Edit a brief | `briefId`, `patch`, `reason` when a run is active |
| `brief_submit` | Ask the human to review | `briefId` |
| `brief_comment_list` | Read comment sessions of a brief | `briefId`, optional `status`: `unread` default, `read`, or `all` |
| `brief_comment_create` | Start a comment session with title and first comment | `briefId`, `title`, `body`, one of `field` or `itemId`, optional `quote`, `mentions` |
| `brief_comment_add` | Add a flat comment to an open session | `sessionId`, `body`, optional `quote`, `mentions` |
| `run_get` | Read a run and its sessions | `runId` |
| `run_list` | List runs of a brief | `briefId` |
| `journal_add` | Append a decision record | `briefId`, `runId`, `type`, `refs`, `decision`, `why`; `path:line` refs capture an excerpt, `path` refs read the whole file live |
| `journal_search` | Find decisions | `briefId` or `runId`, optional `ref`, `type` |
| `verify_update` | Move one verify item | `itemId`, `to`, optional `evidence`, `reason` |
| `wrap_request` | Close a run | `runId` |

`brief_submit` never approves. The human approves in the CLI or panel. No MCP tool opens a run; the human starts runs with `runemark open --brief <slug|id>` or `runemark run start <briefId>`. The agent cannot close or reopen sessions; the human does that in the panel. Mentions in a first comment can only target other sessions; mentions in later comments can target a comment in the same session or another session in the brief.

All tools are limited to the bound session scope: briefing sessions can only work on the bound brief, and run sessions must pass the bound `briefId`/`runId`. Missing scope returns `binding_missing`; mismatched scope returns `binding_mismatch`, both `kind=needs_user`.
