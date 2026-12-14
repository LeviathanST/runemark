# runemark

A brief queue and decision journal for AI coding agents.

A **brief** is the task contract: what to do, why, what to read, and how to prove it is done. A **run** is one execution of a brief inside an agent session. The **journal** records decisions, corrections, constraints, and dead ends so a later agent does not undo a deliberate choice.

The human uses a local panel to approve a brief, judge human-only verify items, and review a run at wrap. Agents use MCP tools and one skill. The store is a local SQLite database served over HTTP.

## Status

Design phase. No code yet.

- Stack: Bun + TypeScript.
- Successor to [ccsm](https://github.com/LeviathanST/ccsm).

Start with [REDESIGN_APP.md](REDESIGN_APP.md), the source of truth for decisions and open questions. The previous tool's verified lessons are in [.claude/lessons/](.claude/lessons/).
