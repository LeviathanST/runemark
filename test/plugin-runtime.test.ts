import { afterEach, describe, expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../plugin/runemark.ts";

const saved = {
  RUNEMARK_BINDING_DIR: process.env.RUNEMARK_BINDING_DIR,
  RUNEMARK_ADAPTER_LOG: process.env.RUNEMARK_ADAPTER_LOG,
  FAIL_CONTEXT: process.env.FAIL_CONTEXT,
  FAIL_ATTACH: process.env.FAIL_ATTACH,
};

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function eventLines(path: string): { event: string; sessionId?: string; error?: string }[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { event: string; sessionId?: string; error?: string });
}

describe("openCode plugin runtime events", () => {
  it("logs attach/context results without tokens and surfaces errors", async () => {
    const root = mkdtempSync(join(tmpdir(), "runemark-plugin-runtime-"));
    const bindingDir = join(root, "bindings");
    mkdirSync(bindingDir, { recursive: true });
    const tokenFile = join(root, "agent.token");
    writeFileSync(tokenFile, "agent-secret-token\n", { mode: 0o600 });
    const eventLog = join(root, "adapter-events.jsonl");
    const fakeCli = join(root, "fake-cli");
    writeFileSync(
      fakeCli,
      [
        "#!/usr/bin/env bash",
        'if [ "${FAIL_ATTACH:-}" = "1" ] && { [ "$1" = "session" ] || [ "$1" = "attach" ]; }; then',
        '  echo "attach boom" >&2',
        "  exit 1",
        "fi",
        'if [ "${FAIL_CONTEXT:-}" = "1" ] && [ "$1" = "context" ]; then',
        '  echo "context boom" >&2',
        "  exit 1",
        "fi",
        'if [ "$1" = "context" ]; then',
        '  echo "Runemark context block."',
        "  exit 0",
        "fi",
        "exit 0",
        "",
      ].join("\n"),
      { mode: 0o700 },
    );
    chmodSync(fakeCli, 0o700);
    process.env.RUNEMARK_BINDING_DIR = bindingDir;
    delete process.env.RUNEMARK_ADAPTER_LOG;
    delete process.env.FAIL_CONTEXT;
    delete process.env.FAIL_ATTACH;

    function writeBinding(sessionId: string): void {
      writeFileSync(
        join(bindingDir, `${encodeURIComponent(sessionId)}.json`),
        JSON.stringify({
          url: "http://127.0.0.1:9",
          tokenFile,
          cli: fakeCli,
          skillDir: root,
          sessionKey: "key-1",
          hostRef: "opencode",
          briefId: "brief-1",
          runId: "run-1",
          projectId: "project-1",
          eventLog,
        }),
      );
    }

    const hooks: Record<string, (event: any) => Promise<void>> = {};
    plugin.setup({
      session: {
        hook(name: string, fn: (event: any) => Promise<void>) {
          hooks[name] = fn;
        },
        instructions: { entry: { remove: async () => {} } },
      },
    });

    try {
      const sessionId = "ses_ok";
      writeBinding(sessionId);
      const system: { type: string; text?: string }[] = [];
      await hooks.context({ sessionID: sessionId, system });
      expect(system.map((item) => item.text).join("\n")).toContain("Runemark context block.");
      expect(eventLines(eventLog).map((line) => line.event)).toEqual(["attach_ok", "context_ok"]);
      expect(readFileSync(eventLog, "utf8")).not.toContain("agent-secret-token");

      await hooks.context({ sessionID: sessionId, system: [] });
      expect(eventLines(eventLog)).toHaveLength(2);

      process.env.FAIL_CONTEXT = "1";
      const pointerFail: { type: string; text?: string }[] = [];
      await hooks.context({ sessionID: sessionId, system: pointerFail });
      expect(pointerFail[0]?.text).toContain("Runemark pointer failed");
      const pointerEvents = eventLines(eventLog);
      expect(pointerEvents.at(-1)?.event).toBe("context_error");

      process.env.FAIL_ATTACH = "1";
      const failedSession = "ses_fail";
      writeBinding(failedSession);
      const attachFail: { type: string; text?: string }[] = [];
      await hooks.context({ sessionID: failedSession, system: attachFail });
      expect(attachFail[0]?.text).toContain("Runemark attach failed");
      expect(eventLines(eventLog).at(-1)?.event).toBe("attach_error");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
