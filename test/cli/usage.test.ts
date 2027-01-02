import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startServer } from "../../src/server/http.ts";
import { readHumanToken } from "../../src/server/tokens.ts";

const root = resolve(import.meta.dir, "../..");

async function runCli(args: string[], env: Record<string, string | undefined> = {}) {
  const merged: Record<string, string> = { ...(process.env as Record<string, string>) };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  const child = Bun.spawn(["bun", join(root, "src/cli.ts"), ...args], {
    cwd: root,
    env: merged,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exit] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exit };
}

describe("cli usage errors", () => {
  it("AC-1 prints usage for run start without briefId and sends no HTTP request", async () => {
    let hits = 0;
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch() {
        hits += 1;
        return Response.json({ ok: true });
      },
    });
    try {
      const url = server.url.toString().replace(/\/$/, "");
      const result = await runCli(["run", "start"], { RUNEMARK_URL: url, RUNEMARK_TOKEN: "dummy" });
      expect(result.exit).toBe(1);
      expect(result.stderr).toContain("Missing briefId.");
      expect(result.stderr).toContain("Usage: runemark run start <briefId>");
      expect(result.stderr).toContain("Run `runemark help` to list commands.");
      expect(hits).toBe(0);
    } finally {
      server.stop(true);
    }
  });

  it("AC-2 prints usage for every command missing a required argument and sends no HTTP request", async () => {
    const cases: { args: string[]; usage: string }[] = [
      { args: ["machine", "revoke"], usage: "runemark machine revoke <id>" },
      { args: ["project", "create"], usage: "runemark project create --remote <remote>" },
      { args: ["brief", "show"], usage: "runemark brief show <briefId>" },
      { args: ["brief", "create"], usage: "runemark brief create --project <projectId>" },
      {
        args: ["brief", "create", "--project", "p", "--slug", "s", "--task", "t"],
        usage: "runemark brief create --project <projectId>",
      },
      { args: ["brief", "approve"], usage: "runemark brief approve <briefId>" },
      { args: ["brief", "drop"], usage: "runemark brief drop <briefId>" },
      { args: ["brief", "done"], usage: "runemark brief done <briefId>" },
      { args: ["brief", "delete"], usage: "runemark brief delete <briefId>" },
      { args: ["verify", "add"], usage: "runemark verify add <briefId> <code> <group> <text>" },
      {
        args: ["verify", "add", "b1", "V1", "agent"],
        usage: "runemark verify add <briefId> <code> <group> <text>",
      },
      { args: ["verify"], usage: "runemark verify <itemId> <to>" },
      { args: ["verify", "item-1"], usage: "runemark verify <itemId> <to>" },
      { args: ["run", "get"], usage: "runemark run get <runId>" },
      { args: ["run", "list"], usage: "runemark run list <briefId>" },
      { args: ["wrap"], usage: "runemark wrap <runId>" },
      { args: ["log"], usage: "runemark log <runId>" },
      { args: ["attach"], usage: "runemark attach --run <runId> --session <sessionId>" },
      {
        args: ["attach", "--run", "r1"],
        usage: "runemark attach --run <runId> --session <sessionId>",
      },
      {
        args: ["pointer"],
        usage: "runemark pointer --run <runId> | --brief <briefId> | --project <projectId>",
      },
      {
        args: ["context"],
        usage: "runemark context --run <runId> | --brief <briefId> | --project <projectId>",
      },
      { args: ["journal", "add"], usage: "runemark journal add --brief <briefId>" },
      {
        args: ["journal", "add", "--brief", "b1", "--decision", "d"],
        usage: "runemark journal add --brief <briefId>",
      },
    ];
    let hits = 0;
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch() {
        hits += 1;
        return Response.json({ ok: true });
      },
    });
    try {
      const url = server.url.toString().replace(/\/$/, "");
      for (const entry of cases) {
        const result = await runCli(entry.args, { RUNEMARK_URL: url, RUNEMARK_TOKEN: "dummy" });
        expect(result.exit).toBe(1);
        expect(result.stderr).toContain(`Usage: ${entry.usage}`);
        expect(result.stderr).toContain("Run `runemark help` to list commands.");
        expect(result.stdout).toBe("");
      }
      expect(hits).toBe(0);
    } finally {
      server.stop(true);
    }
  });
});

async function withTempServer(fn: (env: {
  url: string;
  dbPath: string;
  humanHeaders: Record<string, string>;
  post: (path: string, headers: Record<string, string>, body: unknown) => Promise<Record<string, any>>;
  get: (path: string, headers: Record<string, string>) => Promise<Record<string, any>>;
}) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "runemark-cli-list-"));
  const dbPath = join(dir, "runemark.db");
  const tokenPath = join(dir, "human.token");
  const previous = process.env.RUNEMARK_DB;
  process.env.RUNEMARK_DB = dbPath;
  const started = startServer({ port: 0, tokenPath });
  const humanToken = readHumanToken(tokenPath)!;
  const humanHeaders = { authorization: `Bearer ${humanToken}`, "content-type": "application/json" };
  const request = async (method: string, path: string, headers: Record<string, string>, body?: unknown) => {
    const response = await fetch(`${started.url}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return (await response.json()) as Record<string, any>;
  };
  const post = (path: string, headers: Record<string, string>, body: unknown) => request("POST", path, headers, body);
  const get = (path: string, headers: Record<string, string>) => request("GET", path, headers);
  try {
    await fn({ url: started.url, dbPath, humanHeaders, post, get });
  } finally {
    await started.server.stop(true);
    started.db.close();
    if (previous === undefined) delete process.env.RUNEMARK_DB;
    else process.env.RUNEMARK_DB = previous;
    rmSync(dir, { recursive: true, force: true });
  }
}

async function seedBriefs(env: {
  humanHeaders: Record<string, string>;
  post: (path: string, headers: Record<string, string>, body: unknown) => Promise<Record<string, any>>;
  get: (path: string, headers: Record<string, string>) => Promise<Record<string, any>>;
}): Promise<Record<string, any>[]> {
  const project = await env.post("/api/projects", env.humanHeaders, { remote: "github.com/test/cli-list" });
  await env.post("/api/briefs", env.humanHeaders, {
    projectId: project.project.id,
    slug: "alpha",
    task: "Alpha",
    why: "First",
  });
  await Bun.sleep(5);
  await env.post("/api/briefs", env.humanHeaders, {
    projectId: project.project.id,
    slug: "longer-slug",
    task: "Beta",
    why: "Second",
  });
  const state = await env.get("/api/state", env.humanHeaders);
  return state.briefs as { slug: string; status: string }[];
}

describe("brief list output", () => {
  it("AC-3 prints one slug and status line per brief, with no header", async () => {
    await withTempServer(async (env) => {
      const briefs = await seedBriefs(env);
      const result = await runCli(["brief", "list"], { RUNEMARK_DB: env.dbPath, RUNEMARK_URL: env.url });
      expect(result.exit).toBe(0);
      const width = Math.max(...briefs.map((brief) => brief.slug.length));
      const expected = briefs.map((brief) => `${brief.slug.padEnd(width)}  ${brief.status}`).join("\n");
      expect(result.stdout.trimEnd()).toBe(expected);
      expect(result.stdout).not.toContain("{");
    });
  });

  it("AC-3 prints nothing when the list is empty", async () => {
    await withTempServer(async (env) => {
      const result = await runCli(["brief", "list"], { RUNEMARK_DB: env.dbPath, RUNEMARK_URL: env.url });
      expect(result.exit).toBe(0);
      expect(result.stdout).toBe("");
    });
  });

  it("AC-4 keeps the full brief JSON with --json", async () => {
    await withTempServer(async (env) => {
      const briefs = await seedBriefs(env);
      const result = await runCli(["brief", "list", "--json"], {
        RUNEMARK_DB: env.dbPath,
        RUNEMARK_URL: env.url,
      });
      expect(result.exit).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual(briefs);
    });
  });

  it("AC-5 colors status only on color output and keeps --json plain", async () => {
    await withTempServer(async (env) => {
      const briefs = await seedBriefs(env);
      const projectId = briefs[0].projectId;
      const alpha = briefs.find((brief) => brief.slug === "alpha");
      await env.post(`/api/briefs/${alpha.id}/approve`, env.humanHeaders, {});
      const dropped = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId,
          slug: "missing-work",
          task: "Dropped",
          why: "Color check",
        })
      ).brief;
      await env.post(`/api/briefs/${dropped.id}/drop`, env.humanHeaders, {});
      const done = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId,
          slug: "wrapped-work",
          task: "Done",
          why: "Color check",
        })
      ).brief;
      await env.post(`/api/briefs/${done.id}/approve`, env.humanHeaders, {});
      const run = await env.post("/api/runs", env.humanHeaders, { briefId: done.id, cwd: "/tmp" });
      await env.post(`/api/runs/${run.run.id}/wrap`, env.humanHeaders, { declareEmpty: true });
      await env.post(`/api/briefs/${done.id}/done`, env.humanHeaders, {});

      const colored = await runCli(["brief", "list"], {
        RUNEMARK_DB: env.dbPath,
        RUNEMARK_URL: env.url,
        FORCE_COLOR: "1",
        NO_COLOR: undefined,
      });
      expect(colored.exit).toBe(0);
      expect(colored.stdout).toContain("\x1b[32mready\x1b[0m");
      expect(colored.stdout).toContain("\x1b[33mdraft\x1b[0m");
      expect(colored.stdout).toContain("\x1b[31mdropped\x1b[0m");
      expect(colored.stdout).toContain("\x1b[2mdone\x1b[0m");
      expect(colored.stdout).not.toContain("\x1b[32malpha");
      expect(colored.stdout).toContain("alpha");

      const piped = await runCli(["brief", "list"], { RUNEMARK_DB: env.dbPath, RUNEMARK_URL: env.url });
      expect(piped.exit).toBe(0);
      expect(piped.stdout).not.toContain("\x1b[");

      const noColor = await runCli(["brief", "list"], {
        RUNEMARK_DB: env.dbPath,
        RUNEMARK_URL: env.url,
        FORCE_COLOR: "1",
        NO_COLOR: "1",
      });
      expect(noColor.exit).toBe(0);
      expect(noColor.stdout).not.toContain("\x1b[");

      const json = await runCli(["brief", "list", "--json"], {
        RUNEMARK_DB: env.dbPath,
        RUNEMARK_URL: env.url,
        FORCE_COLOR: "1",
        NO_COLOR: undefined,
      });
      expect(json.exit).toBe(0);
      expect(json.stdout).not.toContain("\x1b[");
      expect(JSON.parse(json.stdout).length).toBe(4);
    });
  });

  it("AC-6 filters by one or more statuses and applies the filter to --json", async () => {
    await withTempServer(async (env) => {
      const briefs = await seedBriefs(env);
      const alpha = briefs.find((brief) => brief.slug === "alpha");
      await env.post(`/api/briefs/${alpha.id}/approve`, env.humanHeaders, {});
      const afterBriefs = (await env.get("/api/state", env.humanHeaders)).briefs as Record<string, any>[];
      const alphaReady = afterBriefs.find((brief) => brief.slug === "alpha");

      const readyOnly = await runCli(["brief", "list", "--status", "ready"], {
        RUNEMARK_DB: env.dbPath,
        RUNEMARK_URL: env.url,
      });
      expect(readyOnly.exit).toBe(0);
      expect(readyOnly.stdout.trimEnd()).toBe("alpha  ready");

      const both = await runCli(["brief", "list", "--status", "ready,longer"], {
        RUNEMARK_DB: env.dbPath,
        RUNEMARK_URL: env.url,
      });
      expect(both.exit).toBe(1);
      expect(both.stderr).toContain(
        "Usage: runemark brief list [--status <status>[,<status>...]] [--json]",
      );

      const two = await runCli(["brief", "list", "--status", "ready,draft"], {
        RUNEMARK_DB: env.dbPath,
        RUNEMARK_URL: env.url,
      });
      expect(two.exit).toBe(0);
      const width = Math.max(...afterBriefs.map((brief) => brief.slug.length));
      const expected = afterBriefs
        .map((brief) => `${brief.slug.padEnd(width)}  ${brief.status}`)
        .sort()
        .join("\n");
      expect(two.stdout.trimEnd().split("\n").sort().join("\n")).toBe(expected);

      const filteredJson = await runCli(["brief", "list", "--status", "ready", "--json"], {
        RUNEMARK_DB: env.dbPath,
        RUNEMARK_URL: env.url,
      });
      expect(filteredJson.exit).toBe(0);
      expect(JSON.parse(filteredJson.stdout)).toEqual([alphaReady]);
    });
  });

  it("AC-6 rejects an invalid or missing --status before calling HTTP", async () => {
    let hits = 0;
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch() {
        hits += 1;
        return Response.json({ ok: true });
      },
    });
    try {
      const url = server.url.toString().replace(/\/$/, "");
      for (const args of [
        ["brief", "list", "--status", "bogus"],
        ["brief", "list", "--status"],
        ["brief", "list", "--status", "ready,"],
      ]) {
        const result = await runCli(args, { RUNEMARK_URL: url, RUNEMARK_TOKEN: "dummy" });
        expect(result.exit).toBe(1);
        expect(result.stderr).toContain(
          "Usage: runemark brief list [--status <status>[,<status>...]] [--json]",
        );
        expect(result.stderr).toContain("Run `runemark help` to list commands.");
      }
      expect(hits).toBe(0);
    } finally {
      server.stop(true);
    }
  });
});

describe("pointer and context output", () => {
  it("resolves brief, project and run pointers and returns injected context", async () => {
    await withTempServer(async (env) => {
      const project = await env.post("/api/projects", env.humanHeaders, {
        remote: "github.com/test/context",
      });
      const projectId = project.project.id;
      const draft = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId,
          slug: "draft-context",
          task: "Draft",
          why: "Check",
        })
      ).brief;
      const ready = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId,
          slug: "ready-context",
          task: "Ready",
          why: "Check",
        })
      ).brief;
      await env.post(`/api/briefs/${ready.id}/verify`, env.humanHeaders, {
        code: "V1",
        group: "agent",
        text: "Check",
        reason: "Test verify item",
      });
      await env.post(`/api/briefs/${ready.id}/approve`, env.humanHeaders, {});
      const run = (await env.post("/api/runs", env.humanHeaders, { briefId: ready.id, cwd: "/tmp" })).run;
      const token = env.humanHeaders.authorization.replace(/^Bearer /, "");
      const cliEnv = { RUNEMARK_URL: env.url, RUNEMARK_TOKEN: token };

      const briefPointer = await runCli(["pointer", "--brief", draft.id], cliEnv);
      expect(briefPointer.exit).toBe(0);
      expect(briefPointer.stdout).toContain("Phase: briefing.");
      expect(briefPointer.stdout).toContain(`briefId: ${draft.id}`);

      const projectPointer = await runCli(["pointer", "--project", projectId], cliEnv);
      expect(projectPointer.exit).toBe(0);
      expect(projectPointer.stdout).toContain(`projectId: ${projectId}`);

      const runPointer = await runCli(["pointer", "--run", run.id], cliEnv);
      expect(runPointer.exit).toBe(0);
      expect(runPointer.stdout).toContain("Phase: executing.");
      expect(runPointer.stdout).toContain(`runId: ${run.id}`);

      const context = await runCli(["context", "--run", run.id], cliEnv);
      expect(context.exit).toBe(0);
      expect(context.stdout).toContain("Runemark hard rules:");
      expect(context.stdout).toContain("Never approve a brief");
      expect(context.stdout).toContain("Runemark protocol (protocols/executing.md):");
      expect(context.stdout).toContain("Phase: executing.");

      const briefingContext = await runCli(["context", "--brief", draft.id], cliEnv);
      expect(briefingContext.exit).toBe(0);
      expect(briefingContext.stdout).toContain("Runemark protocol (protocols/briefing.md):");
      expect(briefingContext.stdout).toContain("Phase: briefing.");

      const jsonContext = await runCli(["context", "--run", run.id, "--json"], cliEnv);
      expect(jsonContext.exit).toBe(0);
      const parsedContext = JSON.parse(jsonContext.stdout) as {
        phase: string;
        parts: { label: string; source?: string; chars: number; tokens_est: number }[];
        injected_tokens: number;
      };
      expect(parsedContext.phase).toBe("executing");
      expect(parsedContext.parts.map((part) => part.label)).toEqual(["hard_rules", "protocol", "pointer"]);
      expect(parsedContext.parts[1]?.source).toBe("protocols/executing.md");
      expect(parsedContext.parts[0]?.tokens_est).toBe(Math.ceil(parsedContext.parts[0]!.chars / 4));
      expect(parsedContext.injected_tokens).toBe(
        parsedContext.parts.reduce((sum, part) => sum + part.tokens_est, 0),
      );

      const conflict = await runCli(["pointer", "--run", run.id, "--brief", draft.id], cliEnv);
      expect(conflict.exit).toBe(1);
      expect(conflict.stderr).toContain("Use only one of --run, --brief or --project.");
    });
  });
});
