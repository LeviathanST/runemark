import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
import { createMachine } from "../src/store/queries.ts";

const repoRoot = resolve(import.meta.dir, "..");
const filter = process.argv[2];
const runs = Number(process.env.RUNEMARK_EVAL_RUNS ?? 3);
const model = process.env.RUNEMARK_EVAL_MODEL;
const traceDir = process.env.RUNEMARK_EVAL_TRACE_DIR;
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
}[] = [];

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
    cliBridge = startCliBridge({ cliPath, url: started.url, token: agent.token });
    const setup = scenario.setup(dir, dbPath, { mcpPort: mcpBridge.port, cliPort: cliBridge.port });
    const sandboxEnv = buildSandboxEnv({
      homeDir,
      cliPath: join(dir, ".opencode", "runemark-cli"),
      runId: setup.runId,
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
      const timeout = new Promise<"timeout">((resolveTimeout) => {
        setTimeout(() => resolveTimeout("timeout"), 180_000);
      });
      const outcome = await Promise.race([proc.exited.then((code) => ({ code })), timeout]);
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

    const check = setup.check({ dir, dbPath, logPath, runId: setup.runId });
    results.push({
      scenario: scenario.name,
      run: index,
      ok: check.ok && !error,
      detail: check.detail,
      ...(error ? { error } : {}),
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
  return { scenario: scenario.name, passed, total: rows.length, runPass: passed === rows.length ? 1 : 0 };
});

const report = {
  date: new Date().toISOString(),
  model: model ?? "default",
  host: "opencode",
  runs,
  summary,
  results,
};

mkdirSync(join(repoRoot, "eval", "results"), { recursive: true });
writeFileSync(join(repoRoot, "eval", "results", "latest.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));

if (summary.some((row) => !row.runPass)) process.exit(1);
