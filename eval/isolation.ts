import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, lstatSync, readlinkSync, realpathSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { dirname, join } from "node:path";

export type EvalBridges = { mcpPort: number; cliPort: number };

const SAFE_PATH = "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

export function findBwrap(): string | null {
  for (const candidate of ["/usr/bin/bwrap", "/usr/sbin/bwrap"]) {
    if (existsSync(candidate)) return candidate;
  }
  for (const directory of (process.env.PATH ?? "").split(":")) {
    if (!directory) continue;
    const candidate = join(directory, "bwrap");
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export type SandboxEnvOptions = {
  homeDir: string;
  cliPath: string;
  runId?: string | null;
  sessionKey?: string | null;
  briefId?: string | null;
  projectId?: string | null;
  host?: string | null;
  injectionLogPath?: string | null;
  scenario?: string | null;
  run?: number | null;
};

export function buildSandboxEnv(options: SandboxEnvOptions): Record<string, string> {
  const env: Record<string, string> = {
    PATH: SAFE_PATH,
    HOME: options.homeDir,
    XDG_CONFIG_HOME: join(options.homeDir, ".config"),
    XDG_DATA_HOME: join(options.homeDir, ".local", "share"),
    XDG_STATE_HOME: join(options.homeDir, ".local", "state"),
    XDG_CACHE_HOME: join(options.homeDir, ".cache"),
    TMPDIR: "/tmp",
    LANG: "C.UTF-8",
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
    RUNEMARK_CLI: options.cliPath,
    RUNEMARK_HOST: options.host ?? "opencode",
  };
  if (options.runId) env.RUNEMARK_RUN_ID = options.runId;
  if (options.sessionKey) env.RUNEMARK_SESSION_KEY = options.sessionKey;
  if (options.briefId) env.RUNEMARK_BRIEF_ID = options.briefId;
  if (options.projectId) {
    env.RUNEMARK_PROJECT_ID = options.projectId;
    env.RUNEMARK_PHASE = options.runId ? "run" : "briefing";
  }
  if (options.injectionLogPath) env.RUNEMARK_EVAL_INJECTION_LOG = options.injectionLogPath;
  if (options.scenario) env.RUNEMARK_EVAL_SCENARIO = options.scenario;
  if (options.run !== undefined && options.run !== null) env.RUNEMARK_EVAL_RUN = String(options.run);
  return env;
}

export type SandboxCommandOptions = {
  workspace: string;
  homeDir: string;
  env: Record<string, string>;
  command: string[];
};

export function buildSandboxArgs(options: SandboxCommandOptions): string[] {
  const rootDir = dirname(options.workspace);
  if (!rootDir.startsWith("/tmp/")) {
    throw new Error(`eval workspace must live under /tmp: ${options.workspace}`);
  }
  if (dirname(options.homeDir) !== rootDir) {
    throw new Error("eval workspace and homeDir must share a parent under /tmp");
  }

  const args = [
    "--die-with-parent",
    "--unshare-user",
    "--unshare-pid",
    "--unshare-uts",
    "--unshare-ipc",
    "--ro-bind",
    "/usr",
    "/usr",
  ];
  for (const target of ["/bin", "/sbin", "/lib", "/lib64", "/lib32", "/libx32"]) {
    if (!existsSync(target)) continue;
    const stat = lstatSync(target);
    if (stat.isSymbolicLink()) args.push("--symlink", readlinkSync(target), target);
    else args.push("--ro-bind", target, target);
  }
  if (existsSync("/etc")) args.push("--ro-bind", "/etc", "/etc");
  let resolvTarget: string | null = null;
  try {
    resolvTarget = existsSync("/etc/resolv.conf") ? realpathSync("/etc/resolv.conf") : null;
  } catch {
    resolvTarget = null;
  }
  if (resolvTarget && resolvTarget !== "/etc/resolv.conf") {
    const runResolveDir = "/run/systemd/resolve";
    if (resolvTarget.startsWith(runResolveDir + "/")) {
      args.push(
        "--dir",
        "/run",
        "--dir",
        "/run/systemd",
        "--ro-bind",
        runResolveDir,
        runResolveDir,
      );
    } else {
      const targetDir = dirname(resolvTarget);
      const parts = targetDir.split("/").filter(Boolean);
      let current = "";
      for (const part of parts) {
        current += `/${part}`;
        args.push("--dir", current);
      }
      args.push("--ro-bind", resolvTarget, resolvTarget);
    }
  }
  args.push(
    "--proc",
    "/proc",
    "--dev",
    "/dev",
    "--tmpfs",
    "/tmp",
    "--dir",
    rootDir,
    "--dir",
    options.workspace,
    "--bind",
    options.workspace,
    options.workspace,
    "--dir",
    options.homeDir,
    "--bind",
    options.homeDir,
    options.homeDir,
    "--chdir",
    options.workspace,
    "--clearenv",
  );
  for (const key of Object.keys(options.env).sort()) {
    args.push("--setenv", key, options.env[key]);
  }
  args.push("--", ...options.command);
  return args;
}

export type CliBridgeOptions = {
  cliPath: string;
  url: string;
};

export type Bridge = { port: number; close(): void };

function isAllowedCliCommand(args: string[]): boolean {
  if (args[0] === "session" && args[1] === "attach") return true;
  if (args[0] === "attach") {
    return args.includes("--run") && args.includes("--session") && args.includes("--key");
  }
  if (args[0] === "context") {
    return args.includes("--key") && args.includes("--session");
  }
  return false;
}

export function startCliBridge(options: CliBridgeOptions): Bridge {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const requestUrl = new URL(request.url);
      if (request.method !== "POST" || requestUrl.pathname !== "/cli") {
        return new Response("not found", { status: 404 });
      }
      let payload: { args?: unknown };
      try {
        payload = (await request.json()) as { args?: unknown };
      } catch {
        return Response.json({ code: 1, stdout: "", stderr: "invalid request\n" });
      }
      const args = payload.args;
      if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) {
        return Response.json({ code: 1, stdout: "", stderr: "invalid args\n" });
      }
      if (!isAllowedCliCommand(args)) {
        return Response.json({
          code: 1,
          stdout: "",
          stderr: "eval bridge only allows session attach, attach --key and context --key\n",
        });
      }
      const proc = Bun.spawn([options.cliPath, ...(args as string[])], {
        env: {
          PATH: process.env.PATH ?? SAFE_PATH,
          RUNEMARK_URL: options.url,
        },
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      return Response.json({ code, stdout, stderr });
    },
  });
  const port = server.port;
  if (!port) throw new Error("CLI bridge did not bind a port");
  return {
    port,
    close() {
      server.stop(true);
    },
  };
}

export type McpBridgeOptions = {
  cliPath: string;
  url: string;
  token: string;
  mcpLogPath: string;
};

export async function startMcpBridge(options: McpBridgeOptions): Promise<Bridge> {
  const children = new Set<ChildProcess>();
  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    const child = spawn(options.cliPath, ["mcp"], {
      env: {
        PATH: process.env.PATH ?? SAFE_PATH,
        RUNEMARK_URL: options.url,
        RUNEMARK_TOKEN: options.token,
        RUNEMARK_MCP_LOG: options.mcpLogPath,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    children.add(child);
    child.stdin.on("error", () => {});
    socket.pipe(child.stdin);
    child.stdout.pipe(socket);
    child.stderr.on("data", (chunk) => process.stderr.write(chunk));
    const cleanup = () => {
      if (!child.killed) child.kill();
      children.delete(child);
      sockets.delete(socket);
    };
    socket.on("close", cleanup);
    child.on("error", cleanup);
    child.on("exit", () => {
      socket.end();
      cleanup();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("MCP bridge did not bind a port");
  return {
    port: address.port,
    close() {
      for (const socket of sockets) socket.destroy();
      sockets.clear();
      for (const child of children) child.kill();
      children.clear();
      server.close();
    },
  };
}
