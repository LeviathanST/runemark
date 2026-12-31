import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { doctorRunemark } from "../src/install.ts";
import { startServer } from "../src/server/http.ts";
import { ensureAgentToken } from "../src/server/tokens.ts";
import { createProject } from "../src/store/queries.ts";

const saved = {
  RUNEMARK_DB: process.env.RUNEMARK_DB,
  RUNEMARK_URL: process.env.RUNEMARK_URL,
  RUNEMARK_ADAPTER_LOG: process.env.RUNEMARK_ADAPTER_LOG,
};

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("doctor checks", () => {
  it("runs general core checks without requiring any host adapter", async () => {
    const root = mkdtempSync(join(tmpdir(), "runemark-doctor-general-"));
    const dbPath = join(root, "data/runemark.db");
    const humanToken = join(root, "data/human.token");
    const adapterLog = join(root, "data/adapter-events.jsonl");
    const configDir = join(root, "no-opencode");
    const serviceDir = join(root, "systemd");
    mkdirSync(serviceDir, { recursive: true });
    writeFileSync(join(serviceDir, "runemark.service"), "[Unit]\n");
    process.env.RUNEMARK_DB = dbPath;
    process.env.RUNEMARK_ADAPTER_LOG = adapterLog;
    const started = startServer({ port: 0, tokenPath: humanToken });
    ensureAgentToken(started.db, join(root, "data/agent.token"));
    createProject(started.db, { remote: "github.com/doctor/test", rootCommit: "doctor-root" });
    process.env.RUNEMARK_URL = started.url;

    try {
      const core = await doctorRunemark({ configDir, serviceDir });
      const names = core.checks.map((check) => check.name);
      expect(core.ok).toBe(true);
      for (const name of [
        "database",
        "human-token",
        "agent-token",
        "server",
        "context-build",
        "pointer-api",
        "service-file",
        "adapter-runtime",
      ]) {
        expect(names).toContain(name);
      }
      for (const name of ["opencode-skill", "opencode-plugin", "opencode-agents-trigger", "opencode-mcp"]) {
        expect(names).not.toContain(name);
      }
      expect(core.checks.find((check) => check.name === "pointer-api")?.ok).toBe(true);
      expect(core.checks.find((check) => check.name === "adapter-runtime")?.detail).toContain("no adapter events yet");

      writeFileSync(
        adapterLog,
        `${JSON.stringify({ at: "2026-12-31T00:00:00.000Z", event: "attach_error", sessionId: "ses_1", error: "boom" })}\n`,
      );
      const failed = await doctorRunemark({ configDir, serviceDir });
      expect(failed.ok).toBe(false);
      expect(failed.checks.find((check) => check.name === "adapter-runtime")?.detail).toContain("attach_error");

      writeFileSync(
        adapterLog,
        `${JSON.stringify({ at: "2026-12-31T00:00:01.000Z", event: "attach_ok", sessionId: "ses_1" })}\n` +
          `${JSON.stringify({ at: "2026-12-31T00:00:02.000Z", event: "context_ok", sessionId: "ses_1" })}\n`,
      );
      const okAgain = await doctorRunemark({ configDir, serviceDir });
      expect(okAgain.ok).toBe(true);
      expect(okAgain.checks.find((check) => check.name === "adapter-runtime")?.detail).toContain("last context_ok");
    } finally {
      started.server.stop(true);
      started.db.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("adds OpenCode host checks only when --host opencode is requested", async () => {
    const root = mkdtempSync(join(tmpdir(), "runemark-doctor-host-"));
    const dbPath = join(root, "data/runemark.db");
    const configDir = join(root, "opencode");
    const serviceDir = join(root, "systemd");
    mkdirSync(serviceDir, { recursive: true });
    writeFileSync(join(serviceDir, "runemark.service"), "[Unit]\n");
    mkdirSync(join(configDir, "skills/work"), { recursive: true });
    mkdirSync(join(configDir, "plugins"), { recursive: true });
    writeFileSync(join(configDir, "plugins/runemark.ts"), "// plugin\n");
    writeFileSync(join(configDir, "AGENTS.md"), "- Runemark context block\n");
    writeFileSync(join(configDir, "opencode.jsonc"), '{"mcp":{"runemark":{}}}\n');
    process.env.RUNEMARK_DB = dbPath;
    process.env.RUNEMARK_ADAPTER_LOG = join(root, "data/adapter-events.jsonl");
    const started = startServer({ port: 0, tokenPath: join(root, "data/human.token") });
    ensureAgentToken(started.db, join(root, "data/agent.token"));
    process.env.RUNEMARK_URL = started.url;

    try {
      const host = await doctorRunemark({ configDir, serviceDir, host: "opencode" });
      const names = host.checks.map((check) => check.name);
      expect(host.ok).toBe(true);
      for (const name of ["opencode-skill", "opencode-plugin", "opencode-agents-trigger", "opencode-mcp"]) {
        expect(names).toContain(name);
      }

      const unknown = await doctorRunemark({ configDir, serviceDir, host: "dsh-tui" });
      expect(unknown.ok).toBe(false);
      expect(unknown.checks.find((check) => check.name === "host-dsh-tui")?.ok).toBe(false);
    } finally {
      started.server.stop(true);
      started.db.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
