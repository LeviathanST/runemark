import { afterEach, describe, expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../plugin/runemark.ts";

const saved = {
  RUNEMARK_BINDING_DIR: process.env.RUNEMARK_BINDING_DIR,
  RUNEMARK_ADAPTER_LOG: process.env.RUNEMARK_ADAPTER_LOG,
  RUNEMARK_SESSION_KEY: process.env.RUNEMARK_SESSION_KEY,
  RUNEMARK_RUN_ID: process.env.RUNEMARK_RUN_ID,
  RUNEMARK_CLI: process.env.RUNEMARK_CLI,
  RUNEMARK_HOST: process.env.RUNEMARK_HOST,
  RUNEMARK_EVAL_INJECTION_LOG: process.env.RUNEMARK_EVAL_INJECTION_LOG,
  RUNEMARK_EVAL_SCENARIO: process.env.RUNEMARK_EVAL_SCENARIO,
  RUNEMARK_EVAL_RUN: process.env.RUNEMARK_EVAL_RUN,
  RUNEMARK_TOKEN: process.env.RUNEMARK_TOKEN,
  PLUGIN_CLI_LOG: process.env.PLUGIN_CLI_LOG,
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
    const cliLog = join(root, "cli-calls.log");
    const eventLog = join(root, "adapter-events.jsonl");
    const fakeCli = join(root, "fake-cli");
    writeFileSync(
      fakeCli,
      [
        "#!/usr/bin/env bash",
        'if [ -n "${PLUGIN_CLI_LOG:-}" ]; then',
        '  printf "%s|token=%s\\n" "$*" "${RUNEMARK_TOKEN:-}" >> "$PLUGIN_CLI_LOG"',
        "fi",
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
    process.env.PLUGIN_CLI_LOG = cliLog;
    process.env.RUNEMARK_TOKEN = "leaked-env-token";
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
      const cliCalls = readFileSync(cliLog, "utf8").trim().split("\n");
      expect(cliCalls.every((line) => line.endsWith("|token="))).toBe(true);
      expect(cliCalls.join("\n")).not.toContain("agent-secret-token");
      expect(cliCalls.join("\n")).not.toContain("leaked-env-token");
      expect(
        cliCalls.some(
          (line) =>
            line.startsWith("attach --run run-1 --session ses_ok --host-ref opencode --key key-1|"),
        ),
      ).toBe(true);
      expect(cliCalls.some((line) => line.startsWith("context --key key-1 --session ses_ok"))).toBe(true);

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

  it("logs eval injection entries from env binding without requiring an agent token", async () => {
    const root = mkdtempSync(join(tmpdir(), "runemark-plugin-eval-"));
    const bindingDir = join(root, "bindings");
    mkdirSync(bindingDir, { recursive: true });
    const logPath = join(root, "injected.jsonl");
    const fakeCli = join(root, "fake-cli");
    writeFileSync(
      fakeCli,
      [
        "#!/usr/bin/env bash",
        'if [ "$1" = "context" ]; then',
        '  if [[ " $* " == *" --json "* ]]; then',
        "    printf '%s' '{\"phase\":\"executing\",\"parts\":[{\"label\":\"hard_rules\",\"text\":\"Rule A\",\"chars\":6,\"tokens_est\":2},{\"label\":\"pointer\",\"text\":\"Pointer Z\",\"chars\":9,\"tokens_est\":3}],\"text\":\"Rule A\\n\\nPointer Z\",\"injected_tokens\":5}'",
        "  else",
        '    echo "Rule A"',
        "  fi",
        "  exit 0",
        "fi",
        "exit 0",
        "",
      ].join("\n"),
      { mode: 0o700 },
    );
    chmodSync(fakeCli, 0o700);
    process.env.RUNEMARK_BINDING_DIR = bindingDir;
    process.env.RUNEMARK_SESSION_KEY = "eval-key";
    process.env.RUNEMARK_RUN_ID = "run-eval";
    process.env.RUNEMARK_CLI = fakeCli;
    process.env.RUNEMARK_HOST = "opencode";
    process.env.RUNEMARK_EVAL_INJECTION_LOG = logPath;
    process.env.RUNEMARK_EVAL_SCENARIO = "eval-scenario";
    process.env.RUNEMARK_EVAL_RUN = "2";
    process.env.RUNEMARK_ADAPTER_LOG = join(root, "adapter-events.jsonl");
    delete process.env.RUNEMARK_TOKEN;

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
      const sessionId = "ses_eval";
      for (let call = 1; call <= 2; call += 1) {
        const system: { type: string; text?: string }[] = [];
        await hooks.context({ sessionID: sessionId, system });
        expect(system[0]?.text).toContain("Pointer Z");
      }
      const entries = readFileSync(logPath, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as any);
      expect(entries).toHaveLength(2);
      expect(entries[0]).toMatchObject({
        scenario: "eval-scenario",
        run: 2,
        call: 1,
        phase: "executing",
        injected_tokens: 5,
      });
      expect(entries[0].parts.map((part: any) => part.label)).toEqual(["hard_rules", "pointer"]);
      expect(entries[1].call).toBe(2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
