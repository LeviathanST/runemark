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
    };
  } | null;
};

type Env = {
  repo: string;
  humanHeaders: Record<string, string>;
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
  const fake = join(home, "fake-opencode.ts");
  writeFileSync(
    fake,
    [
      "#!/usr/bin/env bun",
      'import { writeFileSync } from "node:fs";',
      'writeFileSync(process.env.FAKE_OPENCODE_OUT ?? "", JSON.stringify({',
      "  argv: process.argv.slice(2),",
      "  runId: process.env.RUNEMARK_RUN_ID ?? null,",
      "  env: {",
      "    RUNEMARK_RUN_ID: process.env.RUNEMARK_RUN_ID ?? null,",
      "    RUNEMARK_BRIEF_ID: process.env.RUNEMARK_BRIEF_ID ?? null,",
      "    RUNEMARK_PROJECT_ID: process.env.RUNEMARK_PROJECT_ID ?? null,",
      "    RUNEMARK_SKILL_DIR: process.env.RUNEMARK_SKILL_DIR ?? null,",
      "    RUNEMARK_HOST: process.env.RUNEMARK_HOST ?? null,",
      "  },",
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
  ensureAgentToken(started.db);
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
    await fn({ repo, humanHeaders, project, post, get, open });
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
      expect(result.call?.argv.join(" ")).toContain("--prompt");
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
