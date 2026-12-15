---
name: work
description: Use when a runemark run is active in this pane. Read the brief, work inside it, record decisions, and close the run with evidence.
---

# work

You are working inside a runemark run. The brief is the contract; the journal is the why-not record.

## Hard rules

- Read the brief with `brief_get` before changing code.
- Never approve a brief. Only the human approves.
- Never close a human verify item. Present it with `chờ-human` and stop.
- Never edit the brief to match code you already wrote. If intent changes, ask the human and add a journal entry.
- Add a journal entry at every decision point, before the code that depends on it.
- On wrap, `needs_user` issues go to the human. Do not invent reasons or evidence.
- `refs` must point at real files or symbols you touched.
- No run, no tools. If the pointer is missing, say so and stop.

## Phase

The pointer names the phase. Read its protocol before acting:

- `briefing`: [protocols/briefing.md](protocols/briefing.md)
- `executing`: [protocols/executing.md](protocols/executing.md)
- `resuming`: [protocols/resuming.md](protocols/resuming.md)
- `wrapping`: [protocols/wrapping.md](protocols/wrapping.md)

## Tools

The 12 MCP tools are listed in [reference/tools.md](reference/tools.md). The four you use most:

1. `brief_get`
2. `journal_search`
3. `journal_add`
4. `verify_update`
5. `wrap_request`

## References

- [reference/brief-format.md](reference/brief-format.md)
- [reference/journal-types.md](reference/journal-types.md)
- [reference/verify-states.md](reference/verify-states.md)
- [reference/errors.md](reference/errors.md)
