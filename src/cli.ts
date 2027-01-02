#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { humanTokenPath, readAgentToken, readHumanToken } from "./server/tokens.ts";
import { startServer } from "./server/http.ts";
import { doctorRunemark, setupRunemark } from "./install.ts";
import { runemarkOpen } from "./open.ts";
import { buildInjectedContext, serializeInjectedContext } from "./injected-context.ts";
import type { PointerPhase } from "./pointer.ts";

const base = (process.env.RUNEMARK_URL ?? "http://127.0.0.1:7878").replace(/\/$/, "");

function out(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

function fail(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify({ ok: false, message }, null, 2));
  process.exit(1);
}

function printUsageError(line: string, usage: string): never {
  console.error(line);
  console.error(`Usage: ${usage}`);
  console.error("Run `runemark help` to list commands.");
  process.exit(1);
}

function usageError(missing: string, usage: string): never {
  printUsageError(`Missing ${missing}.`, usage);
}

function requireText(value: unknown, missing: string, usage: string): string {
  if (typeof value !== "string" || value.trim().length === 0) usageError(missing, usage);
  return value;
}

const POINTER_USAGE = "runemark pointer --run <runId> | --brief <briefId> | --project <projectId>";
const CONTEXT_USAGE = "runemark context --run <runId> | --brief <briefId> | --project <projectId> [--json]";

type PointerTarget = { kind: "run" | "brief" | "project"; id: string };

function parsePointerTarget(options: Record<string, string | boolean>, usage: string): PointerTarget {
  const candidates: PointerTarget[] = [];
  for (const kind of ["run", "brief", "project"] as const) {
    const value = options[kind];
    if (value === undefined) continue;
    if (typeof value !== "string" || value.trim().length === 0) {
      usageError(`--${kind} value`, usage);
    }
    candidates.push({ kind, id: value.trim() });
  }
  if (!candidates.length) usageError("--run, --brief or --project", usage);
  if (candidates.length > 1) printUsageError("Use only one of --run, --brief or --project.", usage);
  return candidates[0];
}

async function fetchPointer(target: PointerTarget): Promise<{ phase: PointerPhase; changed: boolean; pointer: string }> {
  const path =
    target.kind === "run"
      ? `/api/runs/${encodeURIComponent(target.id)}/pointer`
      : target.kind === "brief"
        ? `/api/briefs/${encodeURIComponent(target.id)}/pointer`
        : `/api/projects/${encodeURIComponent(target.id)}/pointer`;
  const data = await api(path, "GET", undefined, "token");
  return { phase: data.phase, changed: Boolean(data.changed), pointer: String(data.pointer ?? "") };
}

function flags(args: string[]): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = args[index + 1];
    if (next && !next.startsWith("--")) {
      result[key] = next;
      index += 1;
    } else {
      result[key] = true;
    }
  }
  return result;
}

const useColor = process.env.NO_COLOR === undefined && (Boolean(process.stdout.isTTY) || process.env.FORCE_COLOR === "1");
const paint = (code: string, value: string): string => (useColor ? `\x1b[${code}m${value}\x1b[0m` : value);
const green = (value: string): string => paint("32", value);
const yellow = (value: string): string => paint("33", value);
const red = (value: string): string => paint("31", value);
const dim = (value: string): string => paint("2", value);
const STATUS_COLORS: Record<string, string> = { ready: "32", draft: "33", dropped: "31", done: "2" };

function statusColor(status: string): string {
  const code = STATUS_COLORS[status];
  return code ? paint(code, status) : status;
}

function statusLine(ok: boolean, status: string, label: string, detail: string): string {
  const icon = status === "failed" ? red("✗") : status === "skipped" ? yellow("○") : ok ? green("✓") : red("✗");
  const statusText = status === "failed" ? red(status) : status === "skipped" ? yellow(status) : green(status);
  return `${icon} ${statusText.padEnd(useColor ? 18 : 9)} ${label}${detail ? dim(` - ${detail}`) : ""}`;
}

function printSetup(result: ReturnType<typeof setupRunemark>): void {
  console.log(paint("1", "runemark setup") + (result.dryRun ? dim(" (dry-run)") : ""));
  for (const action of result.actions) {
    console.log(statusLine(action.status !== "failed", action.status, action.name, action.detail));
  }
  if (!result.ok) console.log(red("✗ setup finished with errors"));
  else if (result.dryRun) console.log(green("✓ dry-run complete"));
  else {
    console.log(green("✓ setup complete"));
    console.log(`Panel: ${process.env.RUNEMARK_URL ?? "http://127.0.0.1:7878"}`);
    console.log(`Human token: ${humanTokenPath()}`);
  }
}

function printDoctor(result: Awaited<ReturnType<typeof doctorRunemark>>): void {
  console.log(paint("1", "runemark doctor"));
  for (const check of result.checks) {
    console.log(`${check.ok ? green("✓") : red("✗")} ${check.name}${check.detail ? dim(` - ${check.detail}`) : ""}`);
  }
  const passed = result.checks.filter((check) => check.ok).length;
  console.log(result.ok ? green(`✓ ${passed}/${result.checks.length} checks passed`) : red(`✗ ${passed}/${result.checks.length} checks failed`));
}

function version(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: string };
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function printHelp(): void {
  const line = (command: string, text: string): string => `  ${green(command.padEnd(24))} ${dim(text)}`;
  console.log(`${paint("1", "RUNEMARK")} ${dim(`v${version()}`)}`);
  console.log(dim("brief queue and decision journal for coding agents"));
  console.log("");
  console.log(paint("1", "WORKFLOW"));
  console.log(line("open [--brief <slug|id>] [seed]", "start briefing or continue/start a run"));
  console.log(line("setup [--dry-run]", "install tokens, OpenCode integration and service"));
  console.log(line("doctor [--host <host>]", "check core health; add host integration checks with --host"));
  console.log(line("serve", "run the HTTP server and web panel"));
  console.log(line("mcp", "run the stdio MCP server"));
  console.log(line("session attach --key <key> --session <id>", "bind a host session to a reserved session key"));
  console.log(line("context --run|--brief|--project <id>", "return injected context for a host adapter"));
  console.log("");
  console.log(paint("1", "HUMAN STORE"));
  console.log(line("brief list|show|create", "read or create briefs (list: --status, --json)"));
  console.log(line("brief approve|drop|done", "gate actions on a brief"));
  console.log(line("run start|list|get", "open and inspect runs"));
  console.log(line("verify <id> <to>", "update a verify item"));
  console.log(line("wrap <runId>", "close a run"));
  console.log(line("journal add", "append a human journal entry"));
  console.log("");
  console.log(paint("1", "OPTIONS"));
  console.log(line("--json", "machine-readable output for setup, doctor and brief list"));
  console.log(line("--plain", "disable the OpenTUI screen"));
  console.log("");
  console.log(dim("Run `runemark help` for this screen."));
}

function shouldUseTui(options: Record<string, string | boolean>): boolean {
  return Boolean(
    process.stdout.isTTY &&
      process.stdin.isTTY &&
      !options.json &&
      !options.plain &&
      process.env.RUNEMARK_TUI !== "0" &&
      !process.env.CI,
  );
}

function parseArgs(args: string[]): {
  positionals: string[];
  options: Record<string, string | boolean>;
} {
  const positionals: string[] = [];
  const options: Record<string, string | boolean> = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const key = arg.slice(2);
    const next = args[index + 1];
    if (next && !next.startsWith("--")) {
      options[key] = next;
      index += 1;
    } else {
      options[key] = true;
    }
  }
  return { positionals, options };
}

type ApiAuthMode = "human" | "token" | "capability";

async function api(path: string, method = "GET", body?: unknown, auth: ApiAuthMode = "human"): Promise<any> {
  const token =
    auth === "human"
      ? process.env.RUNEMARK_TOKEN ?? readHumanToken() ?? ""
      : auth === "token"
        ? process.env.RUNEMARK_TOKEN ?? ""
        : "";
  if (auth !== "capability" && !token) {
    throw new Error(`No token. Run \`runemark serve\` and read ${humanTokenPath()}, or set RUNEMARK_TOKEN.`);
  }
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json()) as { ok?: boolean; message?: string; issues?: unknown };
  if (!response.ok || data.ok === false) {
    const error = new Error(data.message ?? `HTTP ${response.status}`) as Error & { issues?: unknown };
    error.issues = data.issues;
    throw error;
  }
  return data;
}

async function main(): Promise<void> {
  const [command, sub, ...rest] = process.argv.slice(2);
  const options = flags(rest);

  if (!command || command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }
  if (command === "--version" || command === "-v") {
    console.log(version());
    return;
  }

  if (command === "mcp") {
    if (!process.env.RUNEMARK_TOKEN) {
      const agent = readAgentToken();
      if (agent) process.env.RUNEMARK_TOKEN = agent;
    }
    await import("./mcp/server.ts");
    return;
  }

  if (command === "setup") {
    const parsed = parseArgs(process.argv.slice(3));
    const result = setupRunemark({
      dryRun: Boolean(parsed.options["dry-run"]),
      noService: Boolean(parsed.options["no-service"]),
      noOpencode: Boolean(parsed.options["no-opencode"]),
    });
    if (parsed.options.json) out(result);
    else if (shouldUseTui(parsed.options)) {
      try {
        const { showSetupTui } = await import("./tui.ts");
        await showSetupTui(result);
      } catch {
        printSetup(result);
      }
    } else printSetup(result);
    if (!result.ok) process.exitCode = 1;
    return;
  }

  if (command === "doctor") {
    const parsed = parseArgs(process.argv.slice(3));
    if (parsed.options.host === true) {
      usageError("--host value", "runemark doctor [--host <host>]");
    }
    const host = parsed.options.host === undefined ? undefined : String(parsed.options.host);
    const result = await doctorRunemark({ host });
    if (parsed.options.json) out(result);
    else if (shouldUseTui(parsed.options)) {
      try {
        const { showDoctorTui } = await import("./tui.ts");
        await showDoctorTui(result);
      } catch {
        printDoctor(result);
      }
    } else printDoctor(result);
    if (!result.ok) process.exitCode = 1;
    return;
  }

  if (command === "open") {
    const parsed = parseArgs(process.argv.slice(3));
    const briefOption = parsed.options.brief;
    const projectOption = parsed.options.project;
    await runemarkOpen({
      seed: parsed.positionals.join(" "),
      brief: briefOption === undefined ? undefined : briefOption === true ? "" : String(briefOption),
      project: projectOption === undefined ? undefined : projectOption === true ? "" : String(projectOption),
      takeover: Boolean(parsed.options.takeover),
    });
    return;
  }

  if (command === "serve") {
    const serveOptions = flags(process.argv.slice(2));
    const port = serveOptions.port ? Number(serveOptions.port) : undefined;
    const started = startServer({ port });
    console.log(`runemark serving ${started.url}`);
    console.log(`human token: ${humanTokenPath()}`);
    return;
  }

  if (command === "machine" && sub === "add") {
    out(await api("/api/machines", "POST", { label: String(options.label ?? rest[0] ?? "agent") }));
    return;
  }
  if (command === "machine" && sub === "list") {
    out(await api("/api/machines"));
    return;
  }
  if (command === "machine" && sub === "revoke") {
    const machineId = requireText(rest[0], "id", "runemark machine revoke <id>");
    out(await api(`/api/machines/${encodeURIComponent(machineId)}`, "DELETE"));
    return;
  }

  if (command === "project" && sub === "create") {
    const remote = requireText(
      options.remote,
      "--remote",
      "runemark project create --remote <remote> [--root <rootCommit>] [--name <name>]",
    );
    out(
      await api("/api/projects", "POST", {
        remote,
        rootCommit: String(options.root ?? ""),
        name: options.name ? String(options.name) : undefined,
      }),
    );
    return;
  }

  if (command === "brief" && sub === "list") {
    const listUsage = "runemark brief list [--status <status>[,<status>...]] [--json]";
    const statuses = ["draft", "ready", "dropped", "done"];
    let statusFilter: Set<string> | null = null;
    if (options.status !== undefined) {
      if (typeof options.status !== "string" || options.status.trim().length === 0) {
        printUsageError("Missing --status value.", listUsage);
      }
      const values = options.status.split(",").map((value) => value.trim());
      const invalid = values.find((value) => !statuses.includes(value));
      if (invalid !== undefined) {
        printUsageError(`Invalid --status value: ${invalid}.`, listUsage);
      }
      statusFilter = new Set(values);
    }
    const data = await api("/api/state");
    let briefs = data.briefs as { slug: string; status: string }[];
    if (statusFilter) briefs = briefs.filter((brief) => statusFilter!.has(brief.status));
    if (options.json) {
      out(briefs);
      return;
    }
    if (!briefs.length) return;
    const width = Math.max(...briefs.map((brief) => brief.slug.length));
    for (const brief of briefs) {
      console.log(`${brief.slug.padEnd(width)}  ${statusColor(brief.status)}`);
    }
    return;
  }
  if (command === "brief" && sub === "show") {
    const briefId = requireText(rest[0], "briefId", "runemark brief show <briefId>");
    out(await api(`/api/briefs/${encodeURIComponent(briefId)}`));
    return;
  }
  if (command === "brief" && sub === "create") {
    const usage =
      "runemark brief create --project <projectId> --slug <slug> --task <text> --why <text>";
    const projectId = requireText(options.project, "--project", usage);
    const slug = requireText(options.slug, "--slug", usage);
    const task = requireText(options.task, "--task", usage);
    const why = requireText(options.why, "--why", usage);
    out(
      await api("/api/briefs", "POST", {
        projectId,
        slug,
        task,
        why,
        context: options.context as string | undefined,
        out: options.out as string | undefined,
        open: options.open as string | undefined,
      }),
    );
    return;
  }
  if (command === "brief" && sub === "approve") {
    const briefId = requireText(rest[0], "briefId", "runemark brief approve <briefId>");
    out(await api(`/api/briefs/${encodeURIComponent(briefId)}/approve`, "POST", {}));
    return;
  }
  if (command === "brief" && sub === "drop") {
    const briefId = requireText(rest[0], "briefId", "runemark brief drop <briefId>");
    out(await api(`/api/briefs/${encodeURIComponent(briefId)}/drop`, "POST", {}));
    return;
  }
  if (command === "brief" && sub === "done") {
    const briefId = requireText(rest[0], "briefId", "runemark brief done <briefId>");
    out(await api(`/api/briefs/${encodeURIComponent(briefId)}/done`, "POST", {}));
    return;
  }
  if (command === "brief" && sub === "delete") {
    const briefId = requireText(rest[0], "briefId", "runemark brief delete <briefId>");
    out(await api(`/api/briefs/${encodeURIComponent(briefId)}`, "DELETE"));
    return;
  }

  if (command === "verify" && sub === "add") {
    const parsed = parseArgs(rest);
    const pos = parsed.positionals;
    const usage = "runemark verify add <briefId> <code> <group> <text>";
    const briefId = requireText(pos[0], "briefId", usage);
    const code = requireText(pos[1], "code", usage);
    const group = requireText(pos[2], "group", usage);
    const text = requireText(pos.slice(3).join(" "), "text", usage);
    out(
      await api(`/api/briefs/${encodeURIComponent(briefId)}/verify`, "POST", {
        code,
        group,
        text,
        reason: parsed.options.reason ? String(parsed.options.reason) : undefined,
      }),
    );
    return;
  }
  if (command === "verify") {
    const usage = "runemark verify <itemId> <to>";
    const itemId = requireText(sub, "itemId", usage);
    const to = requireText(rest[0], "to", usage);
    out(
      await api(`/api/verify/${encodeURIComponent(itemId)}`, "POST", {
        to,
        evidence: options.evidence as string | undefined,
        reason: options.reason as string | undefined,
      }),
    );
    return;
  }

  if (command === "run" && sub === "start") {
    const briefId = requireText(
      rest[0],
      "briefId",
      "runemark run start <briefId> [--cwd <dir>] [--branch <name>] [--host <name>]",
    );
    out(
      await api("/api/runs", "POST", {
        briefId,
        cwd: options.cwd as string | undefined,
        branch: options.branch as string | undefined,
        host: options.host as string | undefined,
      }),
    );
    return;
  }
  if (command === "run" && sub === "get") {
    const runId = requireText(rest[0], "runId", "runemark run get <runId>");
    out(await api(`/api/runs/${encodeURIComponent(runId)}`));
    return;
  }
  if (command === "run" && sub === "list") {
    const briefId = requireText(rest[0], "briefId", "runemark run list <briefId>");
    const data = await api(`/api/briefs/${encodeURIComponent(briefId)}/runs`);
    out(data.runs);
    return;
  }

  if (command === "wrap") {
    const runId = requireText(sub, "runId", "runemark wrap <runId>");
    const data = await api(`/api/runs/${encodeURIComponent(runId)}/wrap`, "POST", {
      declareEmpty: Boolean(options["declare-empty"]),
    });
    out(data);
    return;
  }

  if (command === "log") {
    const runId = requireText(sub, "runId", "runemark log <runId>");
    const data = await api(`/api/runs/${encodeURIComponent(runId)}/journal`);
    out(data.journal);
    return;
  }

  if (command === "attach") {
    const attachOptions = flags(process.argv.slice(2));
    const usage = "runemark attach --run <runId> --session <sessionId> [--host-ref <ref>] [--key <sessionKey>]";
    const runId = requireText(attachOptions.run, "--run", usage);
    const sessionId = requireText(attachOptions.session, "--session", usage);
    const key = attachOptions.key === undefined ? null : requireText(attachOptions.key, "--key", usage);
    out(
      await api(
        `/api/runs/${encodeURIComponent(runId)}/attach`,
        "POST",
        {
          sessionId,
          hostRef: String(attachOptions["host-ref"] ?? ""),
          ...(key ? { key } : {}),
        },
        key ? "capability" : "token",
      ),
    );
    return;
  }

  if (command === "pointer") {
    const pointerOptions = flags(process.argv.slice(2));
    const target = parsePointerTarget(pointerOptions, POINTER_USAGE);
    const state = await fetchPointer(target);
    console.log(state.pointer);
    return;
  }

  if (command === "context") {
    const contextOptions = flags(process.argv.slice(2));
    if (contextOptions.key !== undefined || contextOptions.session !== undefined) {
      const usage = "runemark context --key <sessionKey> --session <sessionId> [--run <runId>] [--json]";
      const key = requireText(contextOptions.key, "--key", usage);
      const sessionId = requireText(contextOptions.session, "--session", usage);
      const data = await api("/api/sessions/context", "POST", {
        key,
        sessionId,
        runId: contextOptions.run === undefined ? undefined : String(contextOptions.run),
      }, "capability");
      const injected = buildInjectedContext({
        phase: data.phase,
        pointer: String(data.pointer ?? ""),
        includeResuming: Boolean(data.changed),
      });
      if (contextOptions.json) out(serializeInjectedContext(injected));
      else console.log(injected.text);
      return;
    }
    const target = parsePointerTarget(contextOptions, CONTEXT_USAGE);
    const state = await fetchPointer(target);
    const injected = buildInjectedContext({
      phase: state.phase,
      pointer: state.pointer,
      includeResuming: state.changed,
    });
    if (contextOptions.json) out(serializeInjectedContext(injected));
    else console.log(injected.text);
    return;
  }

  if (command === "session" && sub === "attach") {
    const sessionOptions = flags(process.argv.slice(2));
    const usage = "runemark session attach --key <sessionKey> --session <sessionId> --host-ref <host>";
    const key = requireText(sessionOptions.key, "--key", usage);
    const sessionId = requireText(sessionOptions.session, "--session", usage);
    out(
      await api("/api/sessions/attach", "POST", {
        key,
        sessionId,
        hostRef: sessionOptions["host-ref"] === undefined ? undefined : String(sessionOptions["host-ref"]),
      }, "capability"),
    );
    return;
  }

  if (command === "journal" && sub === "add") {
    const usage =
      "runemark journal add --brief <briefId> --decision <text> --why <text> [--type <type>] [--refs <a,b>] [--rejected <text>] [--evidence <text>]";
    const briefId = requireText(options.brief, "--brief", usage);
    const decision = requireText(options.decision, "--decision", usage);
    const why = requireText(options.why, "--why", usage);
    const data = await api(`/api/briefs/${encodeURIComponent(briefId)}/journal`, "POST", {
      runId: options.run as string | undefined,
      type: String(options.type ?? "correction"),
      refs: options.refs ? String(options.refs).split(",") : [],
      decision,
      why,
      rejected: String(options.rejected ?? ""),
      evidence: String(options.evidence ?? ""),
    });
    out(data.entry);
    return;
  }

  console.error(red(`✗ unknown command: ${process.argv.slice(2).join(" ")}`));
  console.error(dim("Run `runemark help` to list commands."));
  process.exitCode = 1;
}

main().catch(fail);
