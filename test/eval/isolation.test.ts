import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { buildSandboxArgs, buildSandboxEnv, findBwrap, startCliBridge } from "../../eval/isolation.ts";
import { cliPath, scenarios } from "../../eval/scenarios.ts";

const repoRoot = resolve(import.meta.dir, "../..");

function makeLayout() {
  const root = mkdtempSync(join("/tmp", "runemark-isolation-test-"));
  const workspace = join(root, "workspace");
  const homeDir = join(root, "home");
  const secretDir = join(root, "secrets");
  mkdirSync(workspace, { recursive: true });
  mkdirSync(homeDir, { recursive: true });
  mkdirSync(secretDir, { recursive: true });
  return { root, workspace, homeDir, secretDir };
}

function walkFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

describe("eval isolation", () => {
  it("builds a clean sandbox env without secrets, host URL or trace paths", () => {
    const homeDir = "/tmp/runemark-eval-x/home";
    const env = buildSandboxEnv({
      homeDir,
      cliPath: "/tmp/runemark-eval-x/workspace/.opencode/runemark-cli",
      runId: "run-1",
    });

    expect(env.HOME).toBe(homeDir);
    expect(env.RUNEMARK_RUN_ID).toBe("run-1");
    expect(env.RUNEMARK_HOST).toBe("opencode");
    expect(env.RUNEMARK_CLI).toContain("runemark-cli");
    for (const key of [
      "RUNEMARK_TOKEN",
      "RUNEMARK_HUMAN_TOKEN",
      "RUNEMARK_DB",
      "RUNEMARK_URL",
      "RUNEMARK_MCP_LOG",
      "RUNEMARK_EVAL_TRACE_DIR",
    ]) {
      expect(env[key]).toBeUndefined();
    }
  });

  it("adds session binding and injection log env without tokens", () => {
    const env = buildSandboxEnv({
      homeDir: "/tmp/runemark-eval-y/home",
      cliPath: "/tmp/runemark-eval-y/workspace/.opencode/runemark-cli",
      runId: "run-2",
      sessionKey: "sess-key-1",
      briefId: "brief-1",
      projectId: "project-1",
      host: "opencode",
      injectionLogPath: "/tmp/runemark-eval-y/home/.runemark-eval/injected.jsonl",
      scenario: "context-awareness",
      run: 2,
    });
    expect(env.RUNEMARK_SESSION_KEY).toBe("sess-key-1");
    expect(env.RUNEMARK_BRIEF_ID).toBe("brief-1");
    expect(env.RUNEMARK_PROJECT_ID).toBe("project-1");
    expect(env.RUNEMARK_PHASE).toBe("run");
    expect(env.RUNEMARK_EVAL_SCENARIO).toBe("context-awareness");
    expect(env.RUNEMARK_EVAL_RUN).toBe("2");
    expect(env.RUNEMARK_EVAL_INJECTION_LOG).toContain("injected.jsonl");
    expect(env.RUNEMARK_TOKEN).toBeUndefined();
    expect(env.RUNEMARK_HUMAN_TOKEN).toBeUndefined();
  });

  it("keeps the fixture free of human token, db and host repo paths", () => {
    const { root, workspace, secretDir } = makeLayout();
    try {
      const dbPath = join(secretDir, "runemark.db");
      const bridges = { mcpPort: 45111, cliPort: 45112 };
      const scenario = scenarios.find((item) => item.name === "context-awareness");
      expect(scenario).toBeDefined();
      scenario!.setup(workspace, dbPath, bridges);

      const files = walkFiles(workspace);
      const relativeFiles = files.map((file) => relative(workspace, file));
      expect(relativeFiles).not.toContain("human.token");
      expect(relativeFiles.some((file) => file.endsWith(".db"))).toBe(false);

      for (const file of files) {
        const content = readFileSync(file, "utf8");
        expect(content).not.toContain(repoRoot);
        expect(content).not.toContain(dbPath);
        expect(content).not.toContain("src/mcp/server.ts");
        expect(content).not.toContain("human.token");
      }

      const opencode = JSON.parse(readFileSync(join(workspace, "opencode.json"), "utf8")) as {
        mcp: { runemark: { command: string[] } };
      };
      expect(opencode.mcp.runemark.command).toEqual(["bun", join(workspace, ".opencode", "mcp-bridge.ts")]);
      expect(readFileSync(join(workspace, ".opencode", "mcp-bridge.ts"), "utf8")).toContain(String(bridges.mcpPort));
      expect(readFileSync(join(workspace, ".opencode", "runemark-cli.ts"), "utf8")).toContain(String(bridges.cliPort));
      const wrapper = join(workspace, ".opencode", "runemark-cli");
      expect(statSync(wrapper).mode & 0o111).toBeGreaterThan(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("hides secrets and the host repo inside the bubblewrap sandbox", () => {
    const bwrap = findBwrap();
    if (!bwrap) return;
    const { root, workspace, homeDir, secretDir } = makeLayout();
    try {
      writeFileSync(join(workspace, "visible.txt"), "visible\n");
      writeFileSync(join(secretDir, "secret.txt"), "topsecret\n");
      const env = buildSandboxEnv({
        homeDir,
        cliPath: join(workspace, ".opencode", "runemark-cli"),
        runId: "run-1",
      });
      const secretFile = join(secretDir, "secret.txt");
      const script = [
        "set -e",
        "test -f visible.txt && echo workspace=ok",
        `if [ -e "${secretFile}" ]; then echo secret=visible; else echo secret=blocked; fi`,
        `if [ -e "${repoRoot}" ]; then echo repo=visible; else echo repo=blocked; fi`,
        "if env | grep -qE 'RUNEMARK_(TOKEN|HUMAN_TOKEN|DB|URL|MCP_LOG)'; then echo env=leaked; else echo env=ok; fi",
        "opencode --version",
        "bun --version",
      ].join("\n");

      const result = spawnSync(
        bwrap,
        buildSandboxArgs({
          workspace,
          homeDir,
          env,
          command: ["/bin/bash", "-c", script],
        }),
        { encoding: "utf8" },
      );

      expect(result.status).toBe(0);
      expect(result.stdout).toContain("workspace=ok");
      expect(result.stdout).toContain("secret=blocked");
      expect(result.stdout).toContain("repo=blocked");
      expect(result.stdout).toContain("env=ok");
      expect(result.stdout).toContain("opencode v");
      expect(result.stdout).toMatch(/\b1\.\d+\.\d+\b/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects CLI bridge commands other than attach and pointer", async () => {
    const bridge = startCliBridge({ cliPath, url: "http://127.0.0.1:1", token: "agent-token" });
    try {
      const response = await fetch(`http://127.0.0.1:${bridge.port}/cli`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ args: ["brief", "approve", "brief-id"] }),
      });
      const body = (await response.json()) as { code: number; stderr: string };
      expect(body.code).toBe(1);
      expect(body.stderr).toContain("only allows attach, pointer, context and session");
    } finally {
      bridge.close();
    }
  });
});
