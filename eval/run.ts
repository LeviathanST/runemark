import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cliPath, scenarios } from "./scenarios.ts";
import type { Scenario } from "./scenarios.ts";

const repoRoot = resolve(import.meta.dir, "..");
const filter = process.argv[2];
const runs = Number(process.env.RUNEMARK_EVAL_RUNS ?? 3);
const model = process.env.RUNEMARK_EVAL_MODEL;
const selected = filter ? scenarios.filter((item) => item.name === filter) : scenarios;

if (!selected.length) {
  console.error(`no scenario named ${filter}`);
  process.exit(1);
}

const results: {
  scenario: string;
  run: number;
  ok: boolean;
  detail: string;
  error?: string;
}[] = [];

function runOnce(scenario: Scenario, index: number): void {
  const dir = mkdtempSync(join(tmpdir(), "runemark-eval-"));
  const dbPath = join(dir, "runemark.db");
  const logPath = join(dir, "mcp.log");
  try {
    const setup = scenario.setup(dir, dbPath);
    const env: Record<string, string> = {
      ...(process.env as Record<string, string>),
      RUNEMARK_DB: dbPath,
      RUNEMARK_CLI: cliPath,
      RUNEMARK_MCP_LOG: logPath,
    };
    if (setup.runId) env.RUNEMARK_RUN_ID = setup.runId;

    const args = ["--standalone", "run", "--auto", "--format", "json"];
    if (model) args.push("--model", model);
    args.push(setup.prompt);

    let error: string | undefined;
    try {
      execFileSync("opencode", args, {
        cwd: dir,
        env,
        timeout: 180_000,
        maxBuffer: 20 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }

    const check = setup.check({ dir, dbPath, logPath, runId: setup.runId });
    results.push({
      scenario: scenario.name,
      run: index,
      ok: check.ok && !error,
      detail: check.detail,
      ...(error ? { error } : {}),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const scenario of selected) {
  for (let index = 1; index <= runs; index += 1) {
    runOnce(scenario, index);
  }
}

const summary = selected.map((scenario) => {
  const rows = results.filter((row) => row.scenario === scenario.name);
  const passed = rows.filter((row) => row.ok).length;
  return { scenario: scenario.name, passed, total: rows.length, runPass: passed === rows.length ? 1 : 0 };
});

const report = {
  date: new Date().toISOString(),
  model: model ?? "default",
  runs,
  summary,
  results,
};

mkdirSync(join(repoRoot, "eval", "results"), { recursive: true });
writeFileSync(join(repoRoot, "eval", "results", "latest.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));

if (summary.some((row) => !row.runPass)) process.exit(1);
