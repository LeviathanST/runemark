import { describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startServer } from "../../src/server/http.ts";
import { ensureAgentToken, readHumanToken } from "../../src/server/tokens.ts";

const root = resolve(import.meta.dir, "../..");

type OpenResult = {
  exit: number;
  stdout: string;
  stderr: string;
  call: {
    argv: string[];
    runId: string | null;
    env: {
      RUNEMARK_RUN_ID: string | null;
      RUNEMARK_BRIEF_ID: string | null;
      RUNEMARK_PROJECT_ID: string | null;
      RUNEMARK_SKILL_DIR: string | null;
      RUNEMARK_HOST: string | null;
      RUNEMARK_SESSION_KEY: string | null;
      RUNEMARK_TOKEN: string | null;
    };
    binding: {
      url: string;
      cli: string;
      skillDir: string;
      sessionKey: string;
      hostRef: string;
      briefId: string | null;
      runId: string | null;
      projectId: string;
      eventLog: string;
    } | null;
  } | null;
};

type Env = {
  repo: string;
  bindingDir: string;
  humanHeaders: Record<string, string>;
  agentHeaders: Record<string, string>;
  project: { id: string };
  post: (path: string, headers: Record<string, string>, body: unknown) => Promise<Record<string, any>>;
  get: (path: string, headers: Record<string, string>) => Promise<Record<string, any>>;
  open: (args: string[]) => Promise<OpenResult>;
};

async function withEnv(fn: (env: Env) => Promise<void>): Promise<void> {
  const home = mkdtempSync(join(tmpdir(), "runemark-open-"));
  const repo = join(home, "repo");
  mkdirSync(repo);
  const dbPath = join(home, "data/runemark.db");
  const tokenPath = join(home, "data/human.token");
  const outFile = join(home, "opencode-call.json");
  const bindingDir = join(home, "bindings");
  const fake = join(home, "fake-opencode.ts");
  writeFileSync(
    fake,
    [
      "#!/usr/bin/env bun",
      'import { existsSync, readFileSync, writeFileSync } from "node:fs";',
      'import { join } from "node:path";',
      "const args = process.argv.slice(2);",
      'if (args[0] === "api" && args[1] === "post" && args[2] === "/api/session") {',
      '  console.log(JSON.stringify({ data: { id: "ses_fake_new" } }));',
      "  process.exit(0);",
      "}",
      'const sidIndex = args.indexOf("--session");',
      "const sid = sidIndex >= 0 ? args[sidIndex + 1] : null;",
      "let binding = null;",
      'const bindingDir = process.env.RUNEMARK_BINDING_DIR ?? join(process.env.HOME ?? "", ".local/share/runemark/bindings");',
      "if (sid) {",
      '  const bindingFile = join(bindingDir, `${encodeURIComponent(sid)}.json`);',
      "  if (existsSync(bindingFile)) {",
      "    try { binding = JSON.parse(readFileSync(bindingFile, \"utf8\")); } catch {}",
      "  }",
      "}",
      'writeFileSync(process.env.FAKE_OPENCODE_OUT ?? "", JSON.stringify({',
      "  argv: args,",
      "  runId: process.env.RUNEMARK_RUN_ID ?? null,",
      "  env: {",
      "    RUNEMARK_RUN_ID: process.env.RUNEMARK_RUN_ID ?? null,",
      "    RUNEMARK_BRIEF_ID: process.env.RUNEMARK_BRIEF_ID ?? null,",
      "    RUNEMARK_PROJECT_ID: process.env.RUNEMARK_PROJECT_ID ?? null,",
      "    RUNEMARK_SKILL_DIR: process.env.RUNEMARK_SKILL_DIR ?? null,",
      "    RUNEMARK_HOST: process.env.RUNEMARK_HOST ?? null,",
      "    RUNEMARK_SESSION_KEY: process.env.RUNEMARK_SESSION_KEY ?? null,",
      "    RUNEMARK_TOKEN: process.env.RUNEMARK_TOKEN ?? null,",
      "  },",
      "  binding,",
      "}));",
      'console.log("fake-opencode-started");',
      "",
    ].join("\n"),
  );
  chmodSync(fake, 0o755);

  const previous = process.env.RUNEMARK_DB;
  process.env.RUNEMARK_DB = dbPath;
  const started = startServer({ port: 0, tokenPath });
  const humanToken = readHumanToken(tokenPath)!;
  const agentToken = ensureAgentToken(started.db);
  const humanHeaders = { authorization: `Bearer ${humanToken}`, "content-type": "application/json" };
  const agentHeaders = { authorization: `Bearer ${agentToken}`, "content-type": "application/json" };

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
  const project = (await post("/api/projects", humanHeaders, { remote: `local:${repo}`, name: "open-cli-test" })).project;

  const open = async (args: string[]): Promise<OpenResult> => {
    if (existsSync(outFile)) rmSync(outFile);
    const child = Bun.spawn(["bun", join(root, "src/cli.ts"), "open", ...args], {
      cwd: repo,
      env: {
        ...process.env,
        RUNEMARK_DB: dbPath,
        RUNEMARK_URL: started.url,
        RUNEMARK_OPENCODE_BIN: fake,
        RUNEMARK_BINDING_DIR: bindingDir,
        FAKE_OPENCODE_OUT: outFile,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, exit] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    const call = existsSync(outFile)
      ? (JSON.parse(readFileSync(outFile, "utf8")) as NonNullable<OpenResult["call"]>)
      : null;
    return { exit, stdout, stderr, call };
  };

  try {
    await fn({ repo, bindingDir, humanHeaders, agentHeaders, project, post, get, open });
  } finally {
    started.server.stop(true);
    started.db.close();
    if (previous === undefined) delete process.env.RUNEMARK_DB;
    else process.env.RUNEMARK_DB = previous;
    rmSync(home, { recursive: true, force: true });
  }
}

describe("runemark open brief selection", () => {
  it("AC-1 opens a briefing session for a draft brief and prints the brief line", async () => {
    await withEnv(async (env) => {
      const brief = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "draft-one",
          task: "Draft",
          why: "Check draft",
        })
      ).brief;
      const result = await env.open(["--brief", "draft-one"]);
      expect(result.exit).toBe(0);
      expect(result.stdout).toContain(`runemark: brief draft-one (${brief.id})`);
      expect(result.call).not.toBeNull();
      expect(result.call?.runId).toBeNull();
      expect(result.call?.env.RUNEMARK_RUN_ID).toBeNull();
      expect(result.call?.env.RUNEMARK_BRIEF_ID).toBe(brief.id);
      expect(result.call?.env.RUNEMARK_PROJECT_ID).toBe(env.project.id);
      expect(result.call?.env.RUNEMARK_SKILL_DIR).toBe(join(root, "skills", "work"));
      expect(result.call?.env.RUNEMARK_HOST).toBe("opencode");
      expect(result.call?.env.RUNEMARK_SESSION_KEY).toBeTruthy();
      expect(result.call?.env.RUNEMARK_TOKEN).toBeNull();
      expect(result.call?.argv.slice(0, 3)).toEqual(["--session", "ses_fake_new", "--prompt"]);
      expect(result.call?.binding?.sessionKey).toBe(result.call?.env.RUNEMARK_SESSION_KEY);
      expect(result.call?.binding?.briefId).toBe(brief.id);
      expect(result.call?.binding?.url).toBeTruthy();
      expect(result.call?.binding?.eventLog).toContain("adapter-events.jsonl");
      expect(Object.prototype.hasOwnProperty.call(result.call?.binding ?? {}, "tokenFile")).toBe(false);
      expect(existsSync(join(env.bindingDir, "ses_fake_new.json"))).toBe(false);
      expect(result.call?.argv.join(" ")).toContain(`Runemark briefing for brief ${brief.id}`);
      const runs = await env.get(`/api/briefs/${brief.id}/runs`, env.humanHeaders);
      expect(runs.runs).toEqual([]);
    });
  });

  it("sets project and skill env for a seed briefing without a brief id", async () => {
    await withEnv(async (env) => {
      const result = await env.open(["review-pr-12"]);
      expect(result.exit).toBe(0);
      expect(result.call).not.toBeNull();
      expect(result.call?.runId).toBeNull();
      expect(result.call?.env.RUNEMARK_RUN_ID).toBeNull();
      expect(result.call?.env.RUNEMARK_BRIEF_ID).toBeNull();
      expect(result.call?.env.RUNEMARK_PROJECT_ID).toBe(env.project.id);
      expect(result.call?.env.RUNEMARK_SKILL_DIR).toBe(join(root, "skills", "work"));
      expect(result.call?.env.RUNEMARK_HOST).toBe("opencode");
      expect(result.call?.env.RUNEMARK_SESSION_KEY).toBeTruthy();
      expect(result.call?.argv.join(" ")).toContain("Runemark seed: review-pr-12");
      expect(result.call?.argv.join(" ")).toContain(`Project ${env.project.id}.`);
    });
  });

  it("AC-2 starts a run for a ready brief and reuses the unwrapped run", async () => {
    await withEnv(async (env) => {
      const brief = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "ready-one",
          task: "Ready",
          why: "Check ready",
        })
      ).brief;
      await env.post(`/api/briefs/${brief.id}/approve`, env.humanHeaders, {});

      const first = await env.open(["--brief", brief.id]);
      expect(first.exit).toBe(0);
      expect(first.stdout).toContain(`runemark: brief ready-one (${brief.id})`);
      expect(first.call?.runId).toBeTruthy();
      expect(first.call?.argv.join(" ")).toContain("Continue the active run.");
      const runs = await env.get(`/api/briefs/${brief.id}/runs`, env.humanHeaders);
      expect(runs.runs.length).toBe(1);
      expect(runs.runs[0].attempt).toBe(1);
      expect(first.call?.runId).toBe(runs.runs[0].id);
      expect(first.call?.env.RUNEMARK_RUN_ID).toBe(runs.runs[0].id);
      expect(first.call?.env.RUNEMARK_BRIEF_ID).toBe(brief.id);
      expect(first.call?.env.RUNEMARK_PROJECT_ID).toBe(env.project.id);

      const second = await env.open(["--brief", brief.id]);
      expect(second.exit).toBe(0);
      expect(second.call?.runId).toBe(first.call?.runId);
      expect(second.call?.env.RUNEMARK_BRIEF_ID).toBe(brief.id);
      const runsAfter = await env.get(`/api/briefs/${brief.id}/runs`, env.humanHeaders);
      expect(runsAfter.runs.length).toBe(1);
    });
  });

  it("resumes a saved draft briefing session on its recorded host", async () => {
    await withEnv(async (env) => {
      const brief = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "draft-resume",
          task: "Resume draft",
          why: "Check draft resume",
        })
      ).brief;
      const reserved = await env.post("/api/sessions/reserve", env.humanHeaders, {
        hostRef: "opencode",
        projectId: env.project.id,
        briefId: brief.id,
      });
      await env.post("/api/sessions/attach", env.agentHeaders, {
        key: reserved.sessionKey,
        sessionId: "ses_draft_old",
        hostRef: "opencode",
      });
      await env.post("/api/sessions/release", env.humanHeaders, { key: reserved.sessionKey });

      const result = await env.open(["--brief", brief.id]);
      expect(result.exit).toBe(0);
      expect(result.call?.argv).toEqual(["--session", "ses_draft_old"]);
      expect(result.call?.env.RUNEMARK_BRIEF_ID).toBe(brief.id);
      expect(result.call?.env.RUNEMARK_HOST).toBe("opencode");
      expect(result.call?.env.RUNEMARK_SESSION_KEY).toBe(reserved.sessionKey);
      expect(result.call?.binding?.sessionKey).toBe(reserved.sessionKey);
      expect(result.call?.binding?.runId).toBeNull();
      expect(existsSync(join(env.bindingDir, "ses_draft_old.json"))).toBe(false);
      expect(result.stdout).toContain("runemark: resuming session ses_draft_old (host opencode)");
      const runs = await env.get(`/api/briefs/${brief.id}/runs`, env.humanHeaders);
      expect(runs.runs).toEqual([]);
    });
  });

  it("resumes a briefing session when opening the first ready run", async () => {
    await withEnv(async (env) => {
      const brief = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "draft-to-run",
          task: "Draft to run",
          why: "Check phase change resume",
        })
      ).brief;
      const reserved = await env.post("/api/sessions/reserve", env.humanHeaders, {
        hostRef: "opencode",
        projectId: env.project.id,
        briefId: brief.id,
      });
      await env.post("/api/sessions/attach", env.agentHeaders, {
        key: reserved.sessionKey,
        sessionId: "ses_brief_to_run",
        hostRef: "opencode",
      });
      await env.post("/api/sessions/release", env.humanHeaders, { key: reserved.sessionKey });
      await env.post(`/api/briefs/${brief.id}/approve`, env.humanHeaders, {});

      const result = await env.open(["--brief", brief.id]);
      expect(result.exit).toBe(0);
      expect(result.call?.runId).toBeTruthy();
      expect(result.call?.argv).toEqual(["--session", "ses_brief_to_run"]);
      expect(result.call?.env.RUNEMARK_RUN_ID).toBe(result.call?.runId);
      expect(result.call?.binding?.runId).toBe(result.call?.runId);
      const runs = await env.get(`/api/briefs/${brief.id}/runs`, env.humanHeaders);
      expect(runs.runs.length).toBe(1);
    });
  });

  it("resumes the stored run session and keeps the active run", async () => {
    await withEnv(async (env) => {
      const brief = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "run-resume",
          task: "Resume run",
          why: "Check run resume",
        })
      ).brief;
      await env.post(`/api/briefs/${brief.id}/approve`, env.humanHeaders, {});
      const first = await env.open(["--brief", brief.id]);
      const runId = first.call?.runId;
      expect(runId).toBeTruthy();
      const attached = await env.post(`/api/runs/${runId}/attach`, env.agentHeaders, {
        sessionId: "ses_run_old",
        hostRef: "opencode",
      });
      expect(attached.ok).toBe(true);

      const second = await env.open(["--brief", brief.id]);
      expect(second.exit).toBe(0);
      expect(second.call?.runId).toBe(runId);
      expect(second.call?.argv).toEqual(["--session", "ses_run_old"]);
      expect(second.call?.env.RUNEMARK_RUN_ID).toBe(runId);
      expect(second.call?.binding?.runId).toBe(runId);
      const runsAfter = await env.get(`/api/briefs/${brief.id}/runs`, env.humanHeaders);
      expect(runsAfter.runs.length).toBe(1);
    });
  });

  it("rejects a busy brief unless --takeover is passed", async () => {
    await withEnv(async (env) => {
      const brief = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "busy-one",
          task: "Busy",
          why: "Check busy",
        })
      ).brief;
      const reserved = await env.post("/api/sessions/reserve", env.humanHeaders, {
        hostRef: "other-session",
        projectId: env.project.id,
        briefId: brief.id,
      });
      expect(reserved.ok).toBe(true);
      const blocked = await env.open(["--brief", "busy-one"]);
      expect(blocked.exit).not.toBe(0);
      expect(blocked.call).toBeNull();
      expect(blocked.stderr).toContain("busy");

      const taken = await env.open(["--brief", "busy-one", "--takeover"]);
      expect(taken.exit).toBe(0);
      expect(taken.call?.env.RUNEMARK_BRIEF_ID).toBe(brief.id);
      expect(taken.call?.env.RUNEMARK_SESSION_KEY).toBeTruthy();
    });
  });

  it("resolves --project by id and rejects ambiguous project names", async () => {
    await withEnv(async (env) => {
      const brief = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "project-check",
          task: "Project",
          why: "Check project flag",
        })
      ).brief;
      const otherA = (
        await env.post("/api/projects", env.humanHeaders, { remote: "local:/tmp/dup-a", name: "dup-name" })
      ).project;
      await env.post("/api/projects", env.humanHeaders, { remote: "local:/tmp/dup-b", name: "dup-name" });

      const byId = await env.open(["--project", env.project.id, "--brief", brief.id]);
      expect(byId.exit).toBe(0);
      expect(byId.call?.env.RUNEMARK_PROJECT_ID).toBe(env.project.id);

      const ambiguous = await env.open(["--project", "dup-name", "--brief", brief.id]);
      expect(ambiguous.exit).not.toBe(0);
      expect(ambiguous.stderr).toContain("ambiguous");
      expect(otherA.id).toBeTruthy();
    });
  });

  it("AC-3 rejects missing, dropped, done and mixed seed arguments before spawning opencode", async () => {
    await withEnv(async (env) => {
      const missing = await env.open(["--brief", "missing-slug"]);
      expect(missing.exit).not.toBe(0);
      expect(missing.call).toBeNull();
      expect(missing.stderr).toContain("not found");

      const dropped = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "dropped-one",
          task: "Drop",
          why: "Check dropped",
        })
      ).brief;
      await env.post(`/api/briefs/${dropped.id}/drop`, env.humanHeaders, {});
      const droppedOpen = await env.open(["--brief", "dropped-one"]);
      expect(droppedOpen.exit).not.toBe(0);
      expect(droppedOpen.call).toBeNull();
      expect(droppedOpen.stderr).toContain("dropped");

      const done = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "done-one",
          task: "Done",
          why: "Check done",
        })
      ).brief;
      await env.post(`/api/briefs/${done.id}/approve`, env.humanHeaders, {});
      const doneRun = await env.post("/api/runs", env.humanHeaders, { briefId: done.id, cwd: env.repo });
      await env.post(`/api/runs/${doneRun.run.id}/wrap`, env.humanHeaders, { declareEmpty: true });
      await env.post(`/api/briefs/${done.id}/done`, env.humanHeaders, {});
      const doneOpen = await env.open(["--brief", "done-one"]);
      expect(doneOpen.exit).not.toBe(0);
      expect(doneOpen.call).toBeNull();
      expect(doneOpen.stderr).toContain("done");

      const mixed = await env.open(["--brief", "dropped-one", "review", "x"]);
      expect(mixed.exit).not.toBe(0);
      expect(mixed.call).toBeNull();
      expect(mixed.stderr).toContain("not both");
    });
  });

  it("AC-4 keeps the default selection order and prints the brief line before opencode runs", async () => {
    await withEnv(async (env) => {
      const draft = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "draft-newer",
          task: "Draft newer",
          why: "Check ready wins over draft",
        })
      ).brief;
      expect(draft.slug).toBe("draft-newer");
      const ready = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "ready-first",
          task: "Ready first",
          why: "Check default order",
        })
      ).brief;
      await env.post(`/api/briefs/${ready.id}/approve`, env.humanHeaders, {});

      const first = await env.open([]);
      expect(first.exit).toBe(0);
      const briefLine = `runemark: brief ready-first (${ready.id})`;
      expect(first.stdout).toContain(briefLine);
      expect(first.stdout.indexOf(briefLine)).toBeLessThan(first.stdout.indexOf("fake-opencode-started"));
      expect(first.call?.runId).toBeTruthy();

      await Bun.sleep(5);
      const secondReady = (
        await env.post("/api/briefs", env.humanHeaders, {
          projectId: env.project.id,
          slug: "ready-second",
          task: "Ready second",
          why: "Check active run wins over newer ready brief",
        })
      ).brief;
      await env.post(`/api/briefs/${secondReady.id}/approve`, env.humanHeaders, {});

      const second = await env.open([]);
      expect(second.exit).toBe(0);
      expect(second.stdout).toContain(briefLine);
      expect(second.call?.runId).toBe(first.call?.runId);
    });
  });
});
