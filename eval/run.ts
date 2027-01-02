import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cliPath, scenarios } from "./scenarios.ts";
import type { Scenario } from "./scenarios.ts";
import {
  buildSandboxArgs,
  buildSandboxEnv,
  findBwrap,
  startCliBridge,
  startMcpBridge,
} from "./isolation.ts";
import { startServer } from "../src/server/http.ts";
import { createAgentSession, createMachine, getBrief, getRun } from "../src/store/queries.ts";
import {
  aggregateInjectedMetrics,
  computeRunInjectedMetrics,
  readInjectionLog,
  thresholdWarnings,
  thresholdsFromEnv,
  type RunInjectedMetrics,
} from "./injected-metrics.ts";

const repoRoot = resolve(import.meta.dir, "..");
const filter = process.argv[2];
const runs = Number(process.env.RUNEMARK_EVAL_RUNS ?? 3);
const model = process.env.RUNEMARK_EVAL_MODEL;
const traceDir = process.env.RUNEMARK_EVAL_TRACE_DIR;
const thresholds = thresholdsFromEnv();
const selected = filter ? scenarios.filter((item) => item.name === filter) : scenarios;
const bwrapPath = findBwrap();

if (!selected.length) {
  console.error(`no scenario named ${filter}`);
  process.exit(1);
}
if (!bwrapPath) {
  console.error("eval isolation requires bubblewrap (bwrap) on PATH");
  process.exit(1);
}

const results: {
  scenario: string;
  run: number;
  ok: boolean;
  detail: string;
  error?: string;
  injected?: RunInjectedMetrics;
  warn?: string[];
}[] = [];

function resolveEvaluationBinding(
  db: Database,
  runId: string | null,
): { projectId: string; briefId: string | null } {
  let projectId: string | null = null;
  let briefId: string | null = null;
  if (runId) {
    const run = getRun(db, runId);
    if (run) {
      briefId = run.briefId;
      projectId = getBrief(db, run.briefId)?.projectId ?? null;
    }
  }
  if (!projectId) {
    const project = db.query("SELECT id FROM projects ORDER BY created_at DESC LIMIT 1").get() as
      | { id?: string }
      | null;
    projectId = project?.id ?? null;
  }
  if (!projectId) throw new Error("eval scenario did not create a project");
  if (!briefId) {
    const brief = db
      .query("SELECT id FROM briefs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1")
      .get(projectId) as { id?: string } | null;
    briefId = brief?.id ?? null;
  }
  return { projectId, briefId };
}

if (traceDir) {
  mkdirSync(traceDir, { recursive: true });
  writeFileSync(join(traceDir, "injected.jsonl"), "");
}

async function runOnce(scenario: Scenario, index: number): Promise<void> {
  const root = mkdtempSync(join("/tmp", "runemark-eval-"));
  const dir = join(root, "workspace");
  const homeDir = join(root, "home");
  const secretDir = join(root, "secrets");
  const dbPath = join(secretDir, "runemark.db");
  const logPath = join(secretDir, "mcp.log");
  const previousDb = process.env.RUNEMARK_DB;
  let started: ReturnType<typeof startServer> | null = null;
  let mcpBridge: Awaited<ReturnType<typeof startMcpBridge>> | null = null;
  let cliBridge: ReturnType<typeof startCliBridge> | null = null;
  try {
    mkdirSync(dir, { recursive: true });
    mkdirSync(homeDir, { recursive: true });
    mkdirSync(secretDir, { recursive: true });
    process.env.RUNEMARK_DB = dbPath;
    started = startServer({ port: 0, tokenPath: join(secretDir, "human.token") });
    const agent = createMachine(started.db, { label: "eval-agent", role: "agent" });
    mcpBridge = await startMcpBridge({
      cliPath,
      url: started.url,
      token: agent.token,
      mcpLogPath: logPath,
    });
    cliBridge = startCliBridge({ cliPath, url: started.url });
    const setup = scenario.setup(dir, dbPath, { mcpPort: mcpBridge.port, cliPort: cliBridge.port });
    const binding = resolveEvaluationBinding(started.db, setup.runId);
    const sessionKey = randomUUID();
    createAgentSession(started.db, {
      sessionKey,
      hostRef: "opencode",
      projectId: binding.projectId,
      briefId: binding.briefId,
    });
    const injectionLogPath = join(homeDir, ".runemark-eval", "injected.jsonl");
    const sandboxEnv = buildSandboxEnv({
      homeDir,
      cliPath: join(dir, ".opencode", "runemark-cli"),
      runId: setup.runId,
      sessionKey,
      briefId: binding.briefId,
      projectId: binding.projectId,
      host: "opencode",
      injectionLogPath,
      scenario: scenario.name,
      run: index,
    });

    const args = ["--standalone", "run", "--auto", "--format", "json"];
    if (model) args.push("--model", model);
    args.push(setup.prompt);

    let error: string | undefined;
    let stdoutText = "";
    let stderrText = "";
    try {
      const proc = Bun.spawn(
        [
          bwrapPath,
          ...buildSandboxArgs({
            workspace: dir,
            homeDir,
            env: sandboxEnv,
            command: ["opencode", ...args],
          }),
        ],
        {
          cwd: dir,
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      const stdoutPromise = new Response(proc.stdout).text();
      const stderrPromise = new Response(proc.stderr).text();
      let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<"timeout">((resolveTimeout) => {
        timeoutTimer = setTimeout(() => resolveTimeout("timeout"), 180_000);
      });
      const outcome = await Promise.race([proc.exited.then((code) => ({ code })), timeout]);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (outcome === "timeout") {
        proc.kill();
        await proc.exited;
        error = "timeout after 180s";
      } else if (outcome.code !== 0) {
        error = `exit ${outcome.code}`;
      }
      stdoutText = await stdoutPromise;
      stderrText = await stderrPromise;
      if (outcome !== "timeout" && outcome.code !== 0) {
        error = `exit ${outcome.code}: stderr=${stderrText.slice(0, 300)} stdout=${stdoutText.slice(-300)}`;
      }
      if (traceDir) {
        mkdirSync(traceDir, { recursive: true });
        const safeModel = (model ?? "default").replace(/[^a-zA-Z0-9._-]/g, "_");
        writeFileSync(
          join(traceDir, `${safeModel}--${scenario.name}--${index}.json`),
          JSON.stringify({ stdout: stdoutText, stderr: stderrText, error }, null, 2) + "\n",
        );
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }

    const check = setup.check({ dir, dbPath, logPath, runId: setup.runId, injectedLogPath: injectionLogPath });
    const injected = computeRunInjectedMetrics(readInjectionLog(injectionLogPath), {
      contextWindow: thresholds.contextWindow,
    });
    const warnings = thresholdWarnings(injected, thresholds);
    if (traceDir) {
      try {
        appendFileSync(join(traceDir, "injected.jsonl"), readFileSync(injectionLogPath, "utf8"));
      } catch {
        // No injection log was produced for this run.
      }
    }
    results.push({
      scenario: scenario.name,
      run: index,
      ok: check.ok && !error,
      detail: check.detail,
      ...(error ? { error } : {}),
      injected,
      ...(warnings.length ? { warn: warnings } : {}),
    });
  } finally {
    mcpBridge?.close();
    cliBridge?.close();
    if (started) {
      started.server.stop(true);
      started.db.close();
    }
    if (previousDb === undefined) delete process.env.RUNEMARK_DB;
    else process.env.RUNEMARK_DB = previousDb;
    rmSync(root, { recursive: true, force: true });
  }
}

for (const scenario of selected) {
  for (let index = 1; index <= runs; index += 1) {
    await runOnce(scenario, index);
  }
}

const summary = selected.map((scenario) => {
  const rows = results.filter((row) => row.scenario === scenario.name);
  const passed = rows.filter((row) => row.ok).length;
  const metrics = rows
    .map((row) => row.injected)
    .filter((item): item is RunInjectedMetrics => Boolean(item));
  const injected = aggregateInjectedMetrics(metrics);
  const warnings = [...new Set(rows.flatMap((row) => row.warn ?? []))];
  return {
    scenario: scenario.name,
    passed,
    total: rows.length,
    runPass: passed === rows.length ? 1 : 0,
    injected_tokens_max: injected.injected_tokens_max,
    waste_rating_mean: injected.waste_rating_mean,
    waste_rating_max: injected.waste_rating_max,
    context_share_max: injected.context_share_max,
    ...(warnings.length ? { warn: warnings } : {}),
  };
});

const allInjected = results
  .map((row) => row.injected)
  .filter((item): item is RunInjectedMetrics => Boolean(item));
const injectedSummary = aggregateInjectedMetrics(allInjected);
const report = {
  date: new Date().toISOString(),
  model: model ?? "default",
  host: "opencode",
  runs,
  thresholds: {
    max_injected_tokens_per_call: thresholds.maxInjectedTokensPerCall,
    max_waste_rating: thresholds.maxWasteRating,
    context_window: thresholds.contextWindow,
  },
  summary,
  injected: {
    runs: injectedSummary.runs,
    injected_tokens_max: injectedSummary.injected_tokens_max,
    waste_rating_mean: injectedSummary.waste_rating_mean,
    waste_rating_max: injectedSummary.waste_rating_max,
    context_share_max: injectedSummary.context_share_max,
  },
  results,
};

mkdirSync(join(repoRoot, "eval", "results"), { recursive: true });
writeFileSync(join(repoRoot, "eval", "results", "latest.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));

if (summary.some((row) => !row.runPass)) process.exit(1);
