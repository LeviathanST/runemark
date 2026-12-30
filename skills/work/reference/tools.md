# Tools

| Tool | Use | Required input |
|---|---|---|
| `brief_list` | List briefs | none, optional `projectId` |
| `brief_get` | Read brief, verify, runs, journal | `briefId` |
| `brief_create` | Create a draft | `projectId`, `slug`, `task`, `why` |
| `brief_update` | Edit a brief | `briefId`, `patch`, `reason` when a run is active |
| `brief_submit` | Ask the human to review | `briefId` |
| `brief_comment_list` | Read comment threads of a brief | `briefId`, optional `status`: `unread` default, `read`, or `all` |
| `brief_comment_create` | Add a comment on a draft or ready brief | `briefId`, `body`, one of `field` or `itemId` |
| `brief_comment_reply` | Reply to an open comment thread | `commentId`, `body` |
| `run_get` | Read a run and its sessions | `runId` |
| `run_list` | List runs of a brief | `briefId` |
| `journal_add` | Append a decision record | `briefId`, `runId`, `type`, `refs`, `decision`, `why` |
| `journal_search` | Find decisions | `briefId` or `runId`, optional `ref`, `type` |
| `verify_update` | Move one verify item | `itemId`, `to`, optional `evidence`, `reason` |
| `wrap_request` | Close a run | `runId` |

`brief_submit` never approves. The human approves in the CLI or panel. No MCP tool opens a run; the human starts runs with `runemark open --brief <slug|id>` or `runemark run start <briefId>`. The agent cannot resolve comments; the human resolves them in the panel.
