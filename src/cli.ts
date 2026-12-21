#!/usr/bin/env bun
import { humanTokenPath, readAgentToken, readHumanToken } from "./server/tokens.ts";
import { startServer } from "./server/http.ts";
import { doctorRunemark, setupRunemark } from "./install.ts";
import { runemarkOpen } from "./open.ts";

const base = (process.env.RUNEMARK_URL ?? "http://127.0.0.1:7878").replace(/\/$/, "");
const token = process.env.RUNEMARK_TOKEN ?? readHumanToken() ?? "";

function out(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

function fail(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify({ ok: false, message }, null, 2));
  process.exit(1);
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

async function api(path: string, method = "GET", body?: unknown): Promise<any> {
  if (!token) {
    throw new Error(`No token. Run \`runemark serve\` and read ${humanTokenPath()}, or set RUNEMARK_TOKEN.`);
  }
  const response = await fetch(base + path, {
    method,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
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
    out(result);
    if (!result.ok) process.exitCode = 1;
    return;
  }

  if (command === "doctor") {
    const result = await doctorRunemark();
    out(result);
    if (!result.ok) process.exitCode = 1;
    return;
  }

  if (command === "open") {
    const parsed = parseArgs(process.argv.slice(3));
    await runemarkOpen({ seed: parsed.positionals.join(" ") });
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
    out(await api(`/api/machines/${encodeURIComponent(rest[0])}`, "DELETE"));
    return;
  }

  if (command === "project" && sub === "create") {
    out(await api("/api/projects", "POST", { remote: String(options.remote ?? ""), rootCommit: String(options.root ?? "") }));
    return;
  }

  if (command === "brief" && sub === "list") {
    const data = await api("/api/state");
    out(data.briefs);
    return;
  }
  if (command === "brief" && sub === "show") {
    out(await api(`/api/briefs/${encodeURIComponent(rest[0])}`));
    return;
  }
  if (command === "brief" && sub === "create") {
    out(
      await api("/api/briefs", "POST", {
        projectId: String(options.project ?? ""),
        slug: String(options.slug ?? ""),
        task: String(options.task ?? ""),
        why: String(options.why ?? ""),
        context: options.context as string | undefined,
        out: options.out as string | undefined,
        open: options.open as string | undefined,
      }),
    );
    return;
  }
  if (command === "brief" && sub === "approve") {
    out(await api(`/api/briefs/${encodeURIComponent(rest[0])}/approve`, "POST", {}));
    return;
  }
  if (command === "brief" && sub === "drop") {
    out(await api(`/api/briefs/${encodeURIComponent(rest[0])}/drop`, "POST", {}));
    return;
  }
  if (command === "brief" && sub === "delete") {
    out(await api(`/api/briefs/${encodeURIComponent(rest[0])}`, "DELETE"));
    return;
  }

  if (command === "verify" && sub === "add") {
    out(
      await api(`/api/briefs/${encodeURIComponent(rest[0])}/verify`, "POST", {
        code: rest[1],
        group: rest[2],
        text: rest.slice(3).join(" "),
      }),
    );
    return;
  }
  if (command === "verify") {
    out(
      await api(`/api/verify/${encodeURIComponent(sub)}`, "POST", {
        to: rest[0],
        evidence: options.evidence as string | undefined,
        reason: options.reason as string | undefined,
      }),
    );
    return;
  }

  if (command === "run" && sub === "start") {
    out(
      await api("/api/runs", "POST", {
        briefId: rest[0],
        cwd: options.cwd as string | undefined,
        branch: options.branch as string | undefined,
        host: options.host as string | undefined,
      }),
    );
    return;
  }
  if (command === "run" && sub === "get") {
    out(await api(`/api/runs/${encodeURIComponent(rest[0])}`));
    return;
  }
  if (command === "run" && sub === "list") {
    const data = await api(`/api/briefs/${encodeURIComponent(rest[0])}/runs`);
    out(data.runs);
    return;
  }

  if (command === "wrap") {
    const data = await api(`/api/runs/${encodeURIComponent(sub)}/wrap`, "POST", {
      declareEmpty: Boolean(options["declare-empty"]),
    });
    out(data);
    return;
  }

  if (command === "log") {
    const data = await api(`/api/runs/${encodeURIComponent(sub)}/journal`);
    out(data.journal);
    return;
  }

  if (command === "attach") {
    const attachOptions = flags(process.argv.slice(2));
    out(
      await api(`/api/runs/${encodeURIComponent(String(attachOptions.run))}/attach`, "POST", {
        sessionId: String(attachOptions.session ?? ""),
        hostRef: String(attachOptions["host-ref"] ?? ""),
      }),
    );
    return;
  }

  if (command === "pointer") {
    const pointerOptions = flags(process.argv.slice(2));
    const data = await api(`/api/runs/${encodeURIComponent(String(pointerOptions.run))}/pointer`);
    console.log(data.pointer);
    return;
  }

  if (command === "journal" && sub === "add") {
    const data = await api(`/api/briefs/${encodeURIComponent(String(options.brief))}/journal`, "POST", {
      runId: options.run as string | undefined,
      type: String(options.type ?? "correction"),
      refs: options.refs ? String(options.refs).split(",") : [],
      decision: String(options.decision ?? ""),
      why: String(options.why ?? ""),
      rejected: String(options.rejected ?? ""),
      evidence: String(options.evidence ?? ""),
    });
    out(data.entry);
    return;
  }

  throw new Error(`unknown command: ${process.argv.slice(2).join(" ")}`);
}

main().catch(fail);
