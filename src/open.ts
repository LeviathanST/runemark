import { execFileSync } from "node:child_process";
import { basename, resolve } from "node:path";
import { removeOpencodeBinding, writeOpencodeBinding } from "./opencode-binding.ts";
import { pickOption, promptLine, type PickerIO } from "./picker.ts";
import { agentTokenPath, humanTokenPath, readAgentToken, readHumanToken } from "./server/tokens.ts";

export type OpenOptions = {
  cwd?: string;
  seed?: string;
  brief?: string;
  project?: string;
  takeover?: boolean;
  interactive?: boolean;
  pickerIO?: PickerIO;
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
  resumedSessionId?: string | null;
};

type Project = { id: string; name?: string; canonicalRemote: string; rootCommit: string | null };
type Brief = {
  id: string;
  projectId: string;
  slug: string;
  status: string;
  createdAt: string;
  updatedAt: string;
};
type Run = { id: string; briefId: string; wrappedAt: string | null; attempt?: number };
type OpenOptionBrief = {
  id: string;
  slug: string;
  status: string;
  reviewState: "new" | "submitted" | "changed" | null;
  activeRun: { id: string; attempt: number } | null;
  claim: { live: boolean; sessionId: string | null; hostRef: string; lastSeenAt: string } | null;
  resume?: { sessionId: string; hostRef: string } | null;
};
type PickChoice = { kind: "brief"; briefId: string } | { kind: "new" };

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

function createOpencodeSession(opencode: string, cwd: string, env: Record<string, string>): string {
  let stdout = "";
  try {
    stdout = execFileSync(
      opencode,
      ["api", "post", "/api/session", "-d", JSON.stringify({ location: { directory: cwd } })],
      { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`cannot create OpenCode session: ${message}`);
  }
  let parsed: { data?: { id?: unknown } };
  try {
    parsed = JSON.parse(stdout.trim()) as { data?: { id?: unknown } };
  } catch {
    throw new Error(`cannot parse OpenCode session response: ${stdout.trim().slice(0, 200)}`);
  }
  const id = parsed.data?.id;
  if (typeof id !== "string" || !id) throw new Error("OpenCode session response did not include an id");
  return id;
}

function briefOptionLabel(brief: OpenOptionBrief): string {
  const state = brief.status === "draft" ? `draft (${brief.reviewState ?? "new"})` : brief.status;
  const run = brief.activeRun ? `, active run #${brief.activeRun.attempt}` : "";
  const claim = brief.claim?.live
    ? `, busy ${brief.claim.sessionId ?? "pending"} (${brief.claim.hostRef})`
    : "";
  const resume = brief.resume
    ? `, resume ${brief.resume.hostRef} ${brief.resume.sessionId.slice(0, 8)}`
    : "";
  return `${brief.slug} [${state}${run}${claim}${resume}]`;
}

async function fetchBriefsWithRuns(
  base: string,
  token: string,
  projectId: string,
): Promise<{ briefs: Brief[]; withRuns: { brief: Brief; runs: Run[] }[] }> {
  const state = await request<{ briefs: Brief[] }>(base, token, "/api/state");
  const briefs = state.briefs.filter((brief) => brief.projectId === projectId);
  const withRuns: { brief: Brief; runs: Run[] }[] = [];
  for (const brief of briefs) {
    const runs = await request<{ runs: Run[] }>(base, token, `/api/briefs/${brief.id}/runs`);
    withRuns.push({ brief, runs: runs.runs });
  }
  return { briefs, withRuns };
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

  const seedArg = options.seed?.trim();
  const briefRequested = options.brief !== undefined;
  const briefArg = options.brief?.trim() ?? "";
  if (briefRequested && !briefArg) {
    throw new Error("--brief needs a slug or brief id.");
  }
  if (briefArg && seedArg) {
    throw new Error("Use either --brief <slug|id> or a seed, not both.");
  }
  if (options.project !== undefined && !options.project.trim()) {
    throw new Error("--project needs an id or name.");
  }

  const gitRoot = resolve(gitValue(cwd, ["rev-parse", "--show-toplevel"]) ?? cwd);
  const remote = gitValue(cwd, ["remote", "get-url", "origin"]);
  const identityRemote = remote ?? `local:${gitRoot}`;
  const rootCommit = gitValue(cwd, ["rev-list", "--max-parents=0", "HEAD"])?.split("\n").pop() ?? null;
  const projectName = basename(gitRoot);
  const projectsResponse = await request<{ projects: Project[] }>(base, humanToken, "/api/projects");
  const projects = projectsResponse.projects;

  let project: Project | undefined;
  if (options.project !== undefined) {
    const requested = options.project.trim();
    project = projects.find((item) => item.id === requested);
    if (!project) {
      const matches = projects.filter((item) => (item.name ?? "") === requested);
      if (!matches.length) throw new Error(`project_not_found: ${requested}`);
      if (matches.length > 1) {
        throw new Error(
          `project_ambiguous: ${requested} matches ${matches.map((item) => item.id).join(", ")}; use --project <id>`,
        );
      }
      project = matches[0];
    }
  } else {
    project = projects.find(
      (item) => item.canonicalRemote === identityRemote || (rootCommit && item.rootCommit === rootCommit),
    );
    if (!project) {
      const matches = projects.filter((item) => (item.name ?? "") === projectName);
      if (matches.length === 1) project = matches[0];
      else if (matches.length > 1) {
        throw new Error(
          `project_ambiguous: ${projectName} matches ${matches.map((item) => item.id).join(", ")}; use --project <id>`,
        );
      }
    }
  }

  const ensureProject = async (): Promise<Project> => {
    if (project) return project;
    project = (
      await request<{ project: Project }>(base, humanToken, "/api/projects", "POST", {
        remote: identityRemote,
        rootCommit,
        name: projectName,
      })
    ).project;
    return project;
  };

  let prompt = "";
  let runId: string | null = null;
  let briefId: string | null = null;
  let seed: string | undefined = seedArg;

  const interactive =
    options.interactive ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const pickerIO = options.pickerIO;

  if (!seed && !briefArg && interactive) {
    const choices: { label: string; value: PickChoice; disabled?: boolean; reason?: string }[] = [];
    if (project) {
      const data = await request<{ project: Project; briefs: OpenOptionBrief[] }>(
        base,
        humanToken,
        `/api/projects/${encodeURIComponent(project.id)}/open-options`,
      );
      for (const brief of data.briefs) {
        const disabled = Boolean(brief.claim?.live) && !options.takeover;
        choices.push({
          label: briefOptionLabel(brief),
          value: { kind: "brief", briefId: brief.id },
          disabled,
          reason: disabled
            ? `Brief ${brief.slug} is busy with another live session; pass --takeover to override.`
            : undefined,
        });
      }
    }
    choices.push({ label: "[+] New brief", value: { kind: "new" } });
    const picked = await pickOption(choices, pickerIO);
    if (!picked) {
      return { prompt: "", runId: null, projectId: project?.id ?? "", briefId: null, resumedSessionId: null };
    }
    if (picked.kind === "new") {
      const answer = await promptLine("Seed: ", pickerIO);
      if (!answer) {
        return { prompt: "", runId: null, projectId: project?.id ?? "", briefId: null, resumedSessionId: null };
      }
      seed = answer;
    } else {
      briefId = picked.briefId;
    }
  }

  let selected: Brief | undefined;
  let activeRun: Run | undefined;
  if (briefId) {
    if (!project) {
      throw new Error(`Brief "${briefArg}" not found in project for ${identityRemote}.`);
    }
    const data = await fetchBriefsWithRuns(base, humanToken, project.id);
    selected = data.briefs.find((brief) => brief.id === briefId);
    if (!selected) throw new Error(`Brief "${briefId}" not found in project ${project.name ?? project.id}.`);
    if (selected.status === "dropped" || selected.status === "done") {
      throw new Error(`Brief ${selected.slug} is ${selected.status} and cannot be opened.`);
    }
    activeRun = data.withRuns.find((entry) => entry.brief.id === selected!.id)?.runs.find((run) => !run.wrappedAt);
  } else if (briefArg) {
    if (!project) {
      throw new Error(`Brief "${briefArg}" not found in project for ${identityRemote}.`);
    }
    const data = await fetchBriefsWithRuns(base, humanToken, project.id);
    selected = data.briefs.find((brief) => brief.id === briefArg || brief.slug === briefArg);
    if (!selected) {
      throw new Error(`Brief "${briefArg}" not found in project ${project.name ?? project.id}.`);
    }
    if (selected.status === "dropped" || selected.status === "done") {
      throw new Error(`Brief ${selected.slug} is ${selected.status} and cannot be opened.`);
    }
    activeRun = data.withRuns.find((entry) => entry.brief.id === selected!.id)?.runs.find((run) => !run.wrappedAt);
  } else if (!seed) {
    if (!project) {
      throw new Error("No draft, ready brief, or active run in this project. Use `runemark open <seed>`.");
    }
    const data = await fetchBriefsWithRuns(base, humanToken, project.id);
    const active = data.withRuns.find((entry) => entry.runs.some((run) => !run.wrappedAt));
    const ready = data.withRuns.find((entry) => entry.brief.status === "ready");
    const draft = data.withRuns.find((entry) => entry.brief.status === "draft");
    const chosen = active ?? ready ?? draft;
    if (!chosen) {
      throw new Error("No draft, ready brief, or active run in this project. Use `runemark open <seed>`.");
    }
    selected = chosen.brief;
    activeRun = chosen.runs.find((run) => !run.wrappedAt);
  }

  const requestedHost = options.host ?? process.env.RUNEMARK_HOST ?? "opencode";
  let host = requestedHost;
  let resume: { sessionId: string; hostRef: string } | null = null;
  let reserved: { sessionKey: string };

  if (selected) {
    briefId = selected.id;
    if (!project) throw new Error("Project not found for selected brief.");
    const reservedResult = await request<{
      sessionKey: string;
      resume?: { sessionId: string; hostRef: string } | null;
    }>(base, humanToken, "/api/sessions/reserve", "POST", {
      hostRef: requestedHost,
      projectId: project.id,
      briefId: selected.id,
      takeover: Boolean(options.takeover),
    });
    reserved = reservedResult;
    resume = reservedResult.resume ?? null;
    if (resume) host = resume.hostRef;
    if (selected.status === "draft") {
      prompt = `Runemark briefing for brief ${selected.id}. Follow skill work protocol briefing: read the brief with brief_get, update it with brief_update, then brief_submit. Do not edit code or start a run.`;
    } else if (selected.status === "ready") {
      if (activeRun) {
        runId = activeRun.id;
      } else {
        const started = await request<{ run: Run }>(base, humanToken, "/api/runs", "POST", {
          briefId: selected.id,
          cwd,
          host,
        });
        runId = started.run.id;
      }
      prompt = "Continue the active run.";
    }
    console.log(`runemark: brief ${selected.slug} (${selected.id})`);
    if (resume) console.log(`runemark: resuming session ${resume.sessionId} (host ${resume.hostRef})`);
  } else if (seed) {
    const ensured = await ensureProject();
    const reservedResult = await request<{ sessionKey: string }>(base, humanToken, "/api/sessions/reserve", "POST", {
      hostRef: requestedHost,
      projectId: ensured.id,
      briefId: null,
      takeover: false,
    });
    reserved = reservedResult;
    prompt = [
      `Runemark seed: ${seed}`,
      `Project ${ensured.id}.`,
      "Follow skill work protocol briefing: create a draft brief with brief_create, then call brief_submit.",
      "Do not edit code or start a run. Ask at most three questions with defaults.",
    ].join(" ");
  } else {
    throw new Error("No draft, ready brief, or active run in this project. Use `runemark open <seed>`.");
  }

  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    RUNEMARK_URL: base,
    RUNEMARK_CLI: options.binPath ?? defaultBinPath(),
    RUNEMARK_SKILL_DIR: options.skillDir ?? process.env.RUNEMARK_SKILL_DIR ?? resolve(import.meta.dir, "..", "skills", "work"),
    RUNEMARK_PROJECT_ID: project!.id,
    RUNEMARK_HOST: host,
    RUNEMARK_SESSION_KEY: reserved.sessionKey,
    RUNEMARK_TOKEN: agentToken,
  };
  if (briefId) env.RUNEMARK_BRIEF_ID = briefId;
  if (runId) env.RUNEMARK_RUN_ID = runId;
  let bindingFile: string | null = null;
  try {
    const hostName = host.trim() || "opencode";
    if (hostName !== "opencode") {
      throw new Error(`Unsupported host "${hostName}": only opencode can be reopened for now`);
    }
    const opencode = options.opencodeBin ?? process.env.RUNEMARK_OPENCODE_BIN ?? "opencode";
    const opencodeSessionId = resume?.sessionId ?? createOpencodeSession(opencode, cwd, env);
    bindingFile = writeOpencodeBinding(opencodeSessionId, {
      url: base,
      tokenFile: agentTokenPath(),
      cli: env.RUNEMARK_CLI,
      skillDir: env.RUNEMARK_SKILL_DIR,
      sessionKey: reserved.sessionKey,
      hostRef: hostName,
      briefId,
      runId,
      projectId: project!.id,
    });
    const args = resume ? ["--session", opencodeSessionId] : ["--session", opencodeSessionId, "--prompt", prompt];
    const child = Bun.spawn([opencode, ...args], {
      cwd,
      env,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    });
    const code = await child.exited;
    if (code !== 0) process.exitCode = code;
  } finally {
    if (bindingFile) removeOpencodeBinding(bindingFile);
    await request(base, humanToken, "/api/sessions/release", "POST", { key: reserved.sessionKey }).catch(() => {});
  }

  return { prompt, runId, projectId: project!.id, briefId, resumedSessionId: resume?.sessionId ?? null };
}
