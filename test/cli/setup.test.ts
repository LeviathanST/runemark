import { describe, expect, it } from "bun:test";
import { existsSync, lstatSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

function runCli(args: string[], env: Record<string, string>) {
  const result = Bun.spawnSync(["bun", join(root, "src/cli.ts"), ...args], {
    cwd: root,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exit: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

describe("runemark setup", () => {
  it("creates tokens, symlinks and AGENTS trigger idempotently", () => {
    const home = mkdtempSync(join(tmpdir(), "runemark-setup-test-"));
    const env = {
      HOME: home,
      XDG_CONFIG_HOME: join(home, ".config"),
      RUNEMARK_DB: join(home, "data/runemark.db"),
    };
    try {
      const first = runCli(["setup", "--json", "--no-service", "--no-opencode"], env);
      expect(first.exit).toBe(0);
      const firstResult = JSON.parse(first.stdout) as { ok: boolean; actions: { status: string }[] };
      expect(firstResult.ok).toBe(true);
      expect(firstResult.actions.some((action) => action.status === "created")).toBe(true);

      const pretty = runCli(["setup", "--dry-run", "--no-service", "--no-opencode"], env);
      expect(pretty.exit).toBe(0);
      expect(pretty.stdout).toContain("✓");
      expect(pretty.stdout).toContain("runemark setup");

      const human = join(home, "data/human.token");
      const agent = join(home, "data/agent.token");
      expect(statSync(human).mode & 0o777).toBe(0o600);
      expect(statSync(agent).mode & 0o777).toBe(0o600);

      const skill = join(home, ".config/opencode/skills/work");
      const plugin = join(home, ".config/opencode/plugins/runemark.ts");
      expect(lstatSync(skill).isSymbolicLink()).toBe(true);
      expect(readlinkSync(skill)).toContain("/skills/work");
      expect(lstatSync(plugin).isSymbolicLink()).toBe(true);
      expect(readlinkSync(plugin)).toContain("/plugin/runemark.ts");

      const agents = join(home, ".config/opencode/AGENTS.md");
      expect(readFileSync(agents, "utf8")).toContain("Runemark context block");

      const second = runCli(["setup", "--json", "--no-service", "--no-opencode"], env);
      expect(second.exit).toBe(0);
      const secondResult = JSON.parse(second.stdout) as { ok: boolean; actions: { status: string }[] };
      expect(secondResult.ok).toBe(true);
      expect(secondResult.actions.filter((action) => action.status === "unchanged").length).toBeGreaterThanOrEqual(4);
      expect(existsSync(join(home, ".config/opencode/opencode.json"))).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
