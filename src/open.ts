import { execFileSync } from "node:child_process";
import { basename, resolve } from "node:path";
import { humanTokenPath, readAgentToken, readHumanToken } from "./server/tokens.ts";

export type OpenOptions = {
  cwd?: string;
  seed?: string;
  brief?: string;
  opencodeBin?: string;
  base?: string;
  binPath?: string;
  skillDir?: string;
  host?: string;
};

export type OpenResult = {
  prompt: string;
  runId: string | null;
  projectId: string;
  briefId: string | null;
};

type Project = { id: string; name?: string; canonicalRemote: string; rootCommit: string | null };
type Brief = { id: string; projectId: string; slug: string; status: string; createdAt: string };
type Run = { id: string; briefId: string; wrappedAt: string | null };

function gitValue(cwd: string, args: string[]): string | null {
  try {
    return execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

async function request<T>(
  base: string,
  token: string,
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(base + path, {
    method,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json()) as T & { ok?: boolean; message?: string };
  if (!response.ok || data.ok === false) {
    throw new Error(data.message ?? `HTTP ${response.status}`);
  }
  return data;
}

function defaultBinPath(): string {
  return resolve(import.meta.dir, "..", "bin/runemark");
}

export async function runemarkOpen(options: OpenOptions = {}): Promise<OpenResult> {
  const cwd = resolve(options.cwd ?? process.cwd());
  const base = (options.base ?? process.env.RUNEMARK_URL ?? "http://127.0.0.1:7878").replace(/\/$/, "");
  const humanToken = process.env.RUNEMARK_HUMAN_TOKEN ?? readHumanToken();
  const agentToken = readAgentToken();
  if (!humanToken) {
    throw new Error(`No human token. Run \`runemark setup\` and read ${humanTokenPath()}.`);
  }
  if (!agentToken) {
    throw new Error("No agent token. Run `runemark setup` first.");
  }

  const health = await fetch(`${base}/api/health`).catch(() => null);
  if (!health?.ok) {
    throw new Error(`runemark server is not running at ${base}. Run \`runemark setup\` or \`runemark serve\`.`);
  }

  const seed = options.seed?.trim();
  const briefRequested = options.brief !== undefined;
  const briefArg = options.brief?.trim() ?? "";
  if (briefRequested && !briefArg) {
    throw new Error("--brief needs a slug or brief id.");
  }
  if (briefArg && seed) {
    throw new Error("Use either --brief <slug|id> or a seed, not both.");
  }

  const projectsResponse = await request<{ projects: Project[] }>(base, humanToken, "/api/projects");
  const remote = gitValue(cwd, ["remote", "get-url", "origin"]) ?? `local:${cwd}`;
  const rootCommit = gitValue(cwd, ["rev-list", "--max-parents=0", "HEAD"])?.split("\n").pop() ?? null;
  let project = projectsResponse.projects.find(
    (item) => item.canonicalRemote === remote || (rootCommit && item.rootCommit === rootCommit),
  );
  if (!project) {
    if (briefArg) {
      throw new Error(`Brief "${briefArg}" not found in project for ${remote}.`);
    }
    project = (
      await request<{ project: Project }>(base, humanToken, "/api/projects", "POST", {
        remote,
        rootCommit,
        name: basename(cwd),
      })
    ).project;
  }

  const state = await request<{ briefs: Brief[] }>(base, humanToken, "/api/state");
  const briefs = state.briefs.filter((brief) => brief.projectId === project!.id);
  const withRuns: { brief: Brief; runs: Run[] }[] = [];
  for (const brief of briefs) {
    const runs = await request<{ runs: Run[] }>(base, humanToken, `/api/briefs/${brief.id}/runs`);
    withRuns.push({ brief, runs: runs.runs });
  }

  let prompt = "";
  let runId: string | null = null;
  let briefId: string | null = null;

  let selected: Brief | undefined;
  if (briefArg) {
    selected = briefs.find((brief) => brief.id === briefArg || brief.slug === briefArg);
    if (!selected) {
      throw new Error(`Brief "${briefArg}" not found in project ${project.name ?? project.id}.`);
    }
    if (selected.status === "dropped" || selected.status === "done") {
      throw new Error(`Brief ${selected.slug} is ${selected.status} and cannot be opened.`);
    }
  } else if (!seed) {
    const active = withRuns.find((entry) => entry.runs.some((run) => !run.wrappedAt));
    const ready = withRuns.find((entry) => entry.brief.status === "ready");
    const draft = withRuns.find((entry) => entry.brief.status === "draft");
    selected = active?.brief ?? ready?.brief ?? draft?.brief;
    if (!selected) {
      throw new Error("No draft, ready brief, or active run in this project. Use `runemark open <seed>`.");
    }
  }

  if (selected) {
    briefId = selected.id;
    const entry = withRuns.find((item) => item.brief.id === selected!.id);
    const activeRun = entry?.runs.find((run) => !run.wrappedAt);
    if (selected.status === "draft") {
      prompt = `Runemark briefing for brief ${selected.id}. Follow skill work protocol briefing: read the brief with brief_get, update it with brief_update, then brief_submit. Do not edit code or start a run.`;
    } else if (selected.status === "ready") {
      if (activeRun) {
        runId = activeRun.id;
      } else {
        const started = await request<{ run: Run }>(base, humanToken, "/api/runs", "POST", {
          briefId: selected.id,
          cwd,
        });
        runId = started.run.id;
      }
      prompt = "Continue the active run.";
    }
    console.log(`runemark: brief ${selected.slug} (${selected.id})`);
  } else if (seed) {
    prompt = [
      `Runemark seed: ${seed}`,
      `Project ${project.id}.`,
      "Follow skill work protocol briefing: create a draft brief with brief_create, then call brief_submit.",
      "Do not edit code or start a run. Ask at most three questions with defaults.",
    ].join(" ");
  }

  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    RUNEMARK_URL: base,
    RUNEMARK_CLI: options.binPath ?? defaultBinPath(),
    RUNEMARK_SKILL_DIR: options.skillDir ?? process.env.RUNEMARK_SKILL_DIR ?? resolve(import.meta.dir, "..", "skills", "work"),
    RUNEMARK_PROJECT_ID: project.id,
    RUNEMARK_HOST: options.host ?? process.env.RUNEMARK_HOST ?? "opencode",
    RUNEMARK_TOKEN: agentToken,
  };
  if (briefId) env.RUNEMARK_BRIEF_ID = briefId;
  if (runId) env.RUNEMARK_RUN_ID = runId;
  const opencode = options.opencodeBin ?? process.env.RUNEMARK_OPENCODE_BIN ?? "opencode";
  const child = Bun.spawn([opencode, "--prompt", prompt], {
    cwd,
    env,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await child.exited;
  if (code !== 0) process.exitCode = code;

  return { prompt, runId, projectId: project.id, briefId };
}
