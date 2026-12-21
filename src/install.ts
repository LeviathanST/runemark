import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { databasePath, openRuntime } from "./runtime.ts";
import {
  agentTokenPath,
  ensureAgentToken,
  ensureHumanToken,
  humanTokenPath,
  readAgentToken,
  readHumanToken,
} from "./server/tokens.ts";
import { findMachineByToken } from "./store/queries.ts";
import { openStore } from "./store/db.ts";

export type SetupStatus = "created" | "updated" | "unchanged" | "skipped" | "failed";

export type SetupAction = {
  name: string;
  status: SetupStatus;
  detail: string;
};

export type SetupOptions = {
  dryRun?: boolean;
  noService?: boolean;
  noOpencode?: boolean;
  configDir?: string;
  serviceDir?: string;
  packageRoot?: string;
  binPath?: string;
  bunPath?: string;
};

export type SetupResult = {
  ok: boolean;
  dryRun: boolean;
  actions: SetupAction[];
};

export type DoctorCheck = { name: string; ok: boolean; detail: string };
export type DoctorResult = { ok: boolean; checks: DoctorCheck[] };

const RUNEMARK_TRIGGER =
  "- Khi user nhắc runemark hoặc session có Runemark context block, load skill `work` trước khi hành động; trạng thái brief/run đọc qua MCP, không tự suy từ chat; không có brief/run thì hỏi.";

function defaultConfigDir(): string {
  return process.env.RUNEMARK_OPENCODE_DIR ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "opencode");
}

function defaultServiceDir(): string {
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "systemd/user");
}

function defaultPackageRoot(): string {
  return resolve(import.meta.dir, "..");
}

function ensureSymlink(target: string, link: string, isDir: boolean, dryRun: boolean): SetupAction {
  const absoluteTarget = resolve(target);
  try {
    const stat = lstatSync(link);
    if (!stat.isSymbolicLink()) {
      return { name: link, status: "failed", detail: "exists and is not a symlink; left untouched" };
    }
    const current = readlinkSync(link);
    if (resolve(dirname(link), current) === absoluteTarget) {
      return { name: link, status: "unchanged", detail: `points to ${absoluteTarget}` };
    }
    if (!dryRun) {
      unlinkSync(link);
      symlinkSync(absoluteTarget, link, isDir ? "dir" : "file");
    }
    return { name: link, status: "updated", detail: `points to ${absoluteTarget}` };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      return { name: link, status: "failed", detail: (error as Error).message };
    }
    if (!dryRun) {
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(absoluteTarget, link, isDir ? "dir" : "file");
    }
    return { name: link, status: "created", detail: `points to ${absoluteTarget}` };
  }
}

function ensureAgentsFile(configDir: string, dryRun: boolean): SetupAction {
  const path = join(configDir, "AGENTS.md");
  let current = "";
  if (existsSync(path)) current = readFileSync(path, "utf8");
  if (current.includes("Runemark context block")) {
    return { name: path, status: "unchanged", detail: "runemark trigger present" };
  }
  const next = current.trim().length
    ? `${current.trimEnd()}\n\n## runemark\n${RUNEMARK_TRIGGER}\n`
    : `# Global instructions\n\n## runemark\n${RUNEMARK_TRIGGER}\n`;
  if (!dryRun) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, next);
  }
  return { name: path, status: current ? "updated" : "created", detail: "added runemark trigger" };
}

function quoteSystemd(value: string): string {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value)) return value;
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function serviceUnit(bunPath: string, cliPath: string, dbPath: string): string {
  const env = dbPath && dbPath !== ":memory:" ? `Environment=RUNEMARK_DB=${dbPath}\n` : "";
  return [
    "[Unit]",
    "Description=runemark local server",
    "After=network.target",
    "",
    "[Service]",
    "Type=simple",
    env.trimEnd(),
    `ExecStart=${quoteSystemd(bunPath)} ${quoteSystemd(cliPath)} serve`,
    "Restart=on-failure",
    "RestartSec=2",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ]
    .filter((line) => line !== "")
    .join("\n")
    .concat("\n");
}

function run(command: string, args: string[], options: { env?: NodeJS.ProcessEnv; input?: string } = {}) {
  return spawnSync(command, args, {
    encoding: "utf8",
    env: options.env ?? process.env,
    input: options.input,
  });
}

export function setupRunemark(options: SetupOptions = {}): SetupResult {
  const dryRun = Boolean(options.dryRun);
  const root = options.packageRoot ?? defaultPackageRoot();
  const bin = options.binPath ?? join(root, "bin/runemark");
  const configDir = options.configDir ?? defaultConfigDir();
  const serviceDir = options.serviceDir ?? defaultServiceDir();
  const bunPath = options.bunPath ?? process.execPath;
  const actions: SetupAction[] = [];

  if (dryRun) {
    actions.push({
      name: "tokens",
      status: "skipped",
      detail: `dry-run: would ensure ${humanTokenPath()} and ${agentTokenPath()}`,
    });
  } else {
    const beforeHuman = readHumanToken();
    const beforeAgent = readAgentToken();
    const db = openRuntime();
    try {
      ensureHumanToken(db);
      ensureAgentToken(db);
    } finally {
      db.close();
    }
    const status: SetupStatus =
      beforeHuman && beforeHuman === readHumanToken() && beforeAgent && beforeAgent === readAgentToken()
        ? "unchanged"
        : "updated";
    actions.push({ name: "tokens", status, detail: `human=${humanTokenPath()} agent=${agentTokenPath()}` });
  }

  actions.push(ensureSymlink(join(root, "skills/work"), join(configDir, "skills/work"), true, dryRun));
  actions.push(ensureSymlink(join(root, "plugin/runemark.ts"), join(configDir, "plugins/runemark.ts"), false, dryRun));
  actions.push(ensureAgentsFile(configDir, dryRun));

  if (options.noOpencode || dryRun) {
    actions.push({
      name: "opencode-mcp",
      status: "skipped",
      detail: dryRun ? "dry-run: would run opencode mcp add runemark --global" : "disabled by option",
    });
  } else {
    const opencode = process.env.RUNEMARK_OPENCODE_BIN ?? "opencode";
    const result = run(opencode, ["mcp", "add", "runemark", "--global", "--", bin, "mcp"]);
    if (result.error) {
      actions.push({ name: "opencode-mcp", status: "failed", detail: result.error.message });
    } else if (result.status !== 0) {
      actions.push({
        name: "opencode-mcp",
        status: "failed",
        detail: (result.stderr || result.stdout || `exit ${result.status}`).trim().slice(0, 400),
      });
    } else {
      actions.push({ name: "opencode-mcp", status: "updated", detail: (result.stdout || "configured").trim().slice(0, 400) });
    }
  }

  if (options.noService || dryRun) {
    actions.push({
      name: "systemd",
      status: "skipped",
      detail: dryRun ? `dry-run: would write ${join(serviceDir, "runemark.service")}` : "disabled by option",
    });
  } else {
    const unitPath = join(serviceDir, "runemark.service");
    const content = serviceUnit(bunPath, join(root, "src/cli.ts"), databasePath());
    const previous = existsSync(unitPath) ? readFileSync(unitPath, "utf8") : null;
    if (previous !== content) {
      mkdirSync(dirname(unitPath), { recursive: true });
      writeFileSync(unitPath, content);
    }
    const actionsBefore = actions.length;
    const reload = run("systemctl", ["--user", "daemon-reload"]);
    const enable = run("systemctl", ["--user", "enable", "runemark.service"]);
    const restart = run("systemctl", ["--user", "restart", "runemark.service"]);
    const failed = [reload, enable, restart].find((item) => item.error || item.status !== 0);
    if (failed) {
      actions.push({
        name: "systemd",
        status: previous === content ? "unchanged" : "updated",
        detail: `unit written to ${unitPath}; systemctl failed: ${(failed.error?.message ?? failed.stderr ?? "").trim().slice(0, 300)}`,
      });
    } else {
      actions.push({
        name: "systemd",
        status: previous === content && actions.length === actionsBefore ? "unchanged" : "updated",
        detail: `unit at ${unitPath}; service enabled and restarted`,
      });
    }
  }

  return { ok: actions.every((action) => action.status !== "failed"), dryRun, actions };
}

export async function doctorRunemark(options: { configDir?: string; serviceDir?: string } = {}): Promise<DoctorResult> {
  const configDir = options.configDir ?? defaultConfigDir();
  const serviceDir = options.serviceDir ?? defaultServiceDir();
  const checks: DoctorCheck[] = [];

  const dbPath = databasePath();
  checks.push({
    name: "database",
    ok: existsSync(dbPath),
    detail: dbPath,
  });

  const humanPath = humanTokenPath();
  const humanToken = readHumanToken();
  const agentFile = agentTokenPath();
  const agentToken = readAgentToken();
  let dbReady = false;
  let db: ReturnType<typeof openStore> | null = null;
  try {
    if (existsSync(dbPath)) {
      db = openStore(dbPath);
      dbReady = true;
    }
  } catch {
    dbReady = false;
  }
  const humanRole = db && humanToken ? findMachineByToken(db, humanToken)?.role ?? null : null;
  const agentRole = db && agentToken ? findMachineByToken(db, agentToken)?.role ?? null : null;
  if (db) db.close();

  checks.push({
    name: "human-token",
    ok: Boolean(humanToken && humanRole === "human"),
    detail: humanToken ? `${humanPath} role=${humanRole ?? "invalid"}` : `${humanPath} missing`,
  });
  checks.push({
    name: "agent-token",
    ok: Boolean(agentToken && agentRole === "agent"),
    detail: agentToken ? `${agentFile} role=${agentRole ?? "invalid"}` : `${agentFile} missing`,
  });

  let serverOk = false;
  const base = (process.env.RUNEMARK_URL ?? "http://127.0.0.1:7878").replace(/\/$/, "");
  try {
    const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) });
    const body = (await response.json()) as { ok?: boolean };
    serverOk = response.ok && body.ok === true;
  } catch {
    serverOk = false;
  }
  checks.push({ name: "server", ok: serverOk, detail: `${base}/api/health` });

  const skill = join(configDir, "skills/work");
  checks.push({ name: "skill", ok: existsSync(skill), detail: skill });
  const plugin = join(configDir, "plugins/runemark.ts");
  checks.push({ name: "plugin", ok: existsSync(plugin), detail: plugin });

  const agentsPath = join(configDir, "AGENTS.md");
  const agents = existsSync(agentsPath) ? readFileSync(agentsPath, "utf8") : "";
  checks.push({
    name: "agents-trigger",
    ok: agents.includes("Runemark context block"),
    detail: agentsPath,
  });

  const configFiles = ["opencode.jsonc", "opencode.json"]
    .map((name) => join(configDir, name))
    .filter((path) => existsSync(path));
  const configs = configFiles.map((path) => readFileSync(path, "utf8")).join("\n");
  checks.push({
    name: "opencode-mcp",
    ok: configs.includes('"runemark"'),
    detail: configFiles.join(", ") || join(configDir, "opencode.jsonc"),
  });

  const unitPath = join(serviceDir, "runemark.service");
  checks.push({ name: "service-file", ok: existsSync(unitPath), detail: unitPath });

  const ok = checks.every((check) => check.ok);
  return { ok, checks };
}
