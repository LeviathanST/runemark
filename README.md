# runemark

A brief queue and decision journal for AI coding agents.

A **brief** is the task contract: what to do, why, what to read, and how to prove it is done. A **run** is one execution of a brief inside an agent session. The **journal** records decisions, corrections, constraints, and dead ends so a later agent does not undo a deliberate choice.

The human uses a local panel to approve a brief, judge human-only verify items, and review a run at wrap. Agents use MCP tools and one skill. The store is a local SQLite database served over HTTP.

## Install

Requires Bun and OpenCode.

```sh
bun add -g @leviathanst/runemark
runemark setup
runemark doctor
```

`setup` is idempotent. It creates the human token and the MCP adapter token (`agent.token`) with mode 0600, links the `work` skill and OpenCode plugin, adds the global `AGENTS.md` trigger, registers MCP `runemark`, and installs the `runemark.service` user service. Use `--dry-run`, `--no-service`, or `--no-opencode` to inspect or skip parts. In a terminal, `setup` and `doctor` render an OpenTUI screen; use `--plain` or `--json` for scripts.

`runemark doctor` runs host-neutral core checks for the database, tokens, server, injected context build, pointer API, service file and adapter runtime events. Add `--host opencode` to also check the OpenCode skill, plugin, AGENTS trigger and MCP config.

## Use

Run from a repository:

```sh
runemark open
runemark open <seed>
runemark open --brief <slug|id>
runemark open --project <name|id> [--takeover]
```

`runemark open` resolves the project from `--project`, the git remote or root commit, a unique project name, or a local path fallback. In a terminal with no `--brief`, seed or `--project`, it shows an OpenTUI picker in the panel theme with project briefs, review state, active run, resume target and live session markers plus `[+] New brief` before spawning `opencode`. `--takeover` opens a brief that already has a live session. Non-interactive invocations keep the previous automatic selection order.

`open --brief <slug|id>` opens the chosen brief in the current project: a draft brief gets a briefing session, a ready brief gets a run (or continues its unwrapped run) and an OpenCode session with the Runemark context block. If the brief already has a stored host session, open resumes that session on its recorded host with OpenCode `--session` instead of starting a new one. `open <seed>` starts a new OpenCode briefing session with the project id and seed. Every run is opened by the human; agents cannot start one. The server and panel run at `http://127.0.0.1:7878` after setup.

The CLI TUI covers terminal work (`open` picker, `setup`, `doctor`) and does not replace a dashboard. Use the web panel to monitor briefs, runs and the store.

The `runemark mcp` command is the stdio MCP server configured in OpenCode. It is the only process that reads the MCP adapter token (`agent.token`) and talks to the local HTTP tool route; the OpenCode plugin and host shell receive no token and use tokenless session capability routes.

## CLI

| Command | Purpose |
|---|---|
| `runemark setup` | Install tokens, OpenCode integration, MCP config and user service |
| `runemark open [--brief <slug\|id>] [--project <name\|id>] [--takeover] [seed]` | Resolve the project, pick a brief or seed, resume its old host session or start a new one, and run |
| `runemark doctor [--host <host>]` | Check core health; add host integration checks with `--host` |
| `runemark serve` | Run the HTTP server and panel |
| `runemark mcp` | Run the stdio MCP server |
| `runemark brief`, `runemark run`, `runemark verify`, `runemark wrap` | Human store operations |
| `runemark attach`, `runemark session attach`, `runemark pointer`, `runemark context` | Session claim and run binding, context pointer and injected context for host adapters |

`runemark brief list` prints one line per brief with slug and status; `--status <status>[,<status>...]` filters by status, `--json` returns the full brief records. Status is colored on a terminal; missing required arguments print the command usage on stderr instead of calling the server.

## Development

```sh
bun test
bun src/cli.ts serve
```

Start with [RECIPE.md](RECIPE.md). Details live in [docs/](docs/index.md).
