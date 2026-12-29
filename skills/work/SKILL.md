---
name: work
description: Use when the user mentions runemark or a Runemark context block is present. Brief, execute, resume, or wrap a runemark run.
---

# work

You are working inside a runemark workflow. The brief is the contract; the journal is the why-not record.

## Hard rules

- In briefing, read the seed and repo before asking. You may call `brief_create`, `brief_update`, `brief_submit`. Do not edit code or start a run.
- In an active run, read the brief with `brief_get` before changing code.
- Never approve a brief. Only the human approves.
- Never close a human verify item. Present it with `chờ-human` and stop.
- Never edit the brief to match code you already wrote. If intent changes, ask the human and add a journal entry.
- Add a journal entry at every decision point, before the code that depends on it.
- On wrap, `needs_user` issues go to the human. Do not invent reasons or evidence.
- `refs` must point at real files or symbols you touched.
- Use `path:line` when the decision is about a specific line: the server captures that line at journal time and the panel shows it later. Use `path` alone only when you mean the whole file: nothing is stored and the panel reads the file as it is now. Symbols and decision ids are labels only; URLs do not count as paths.
- If a Runemark context block is active, follow it. If its phase or run is missing or unclear, ask before using run tools.

## Phase

The Runemark context block names the phase. Read its protocol before acting. After compaction or a long turn, load the protocol again if its rules are no longer in front of you:

- `briefing`: [protocols/briefing.md](protocols/briefing.md)
- `executing`: [protocols/executing.md](protocols/executing.md)
- `resuming`: [protocols/resuming.md](protocols/resuming.md)
- `wrapping`: [protocols/wrapping.md](protocols/wrapping.md)

## Tools

The 11 MCP tools are listed in [reference/tools.md](reference/tools.md). The four you use most:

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
