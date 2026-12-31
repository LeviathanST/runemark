import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

// OpenCode plugin. It binds the host session and injects the host-neutral
// Runemark context (hard rules, phase protocol, pointer) before every model call.
type Binding = {
  url?: string;
  tokenFile?: string;
  token?: string;
  cli?: string;
  skillDir?: string;
  sessionKey?: string;
  hostRef?: string;
  briefId?: string | null;
  runId?: string | null;
  projectId?: string | null;
  eventLog?: string;
};

type ResolvedBinding = { binding: Binding | null; error?: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function bindingDir(): string {
  return process.env.RUNEMARK_BINDING_DIR ?? join(homedir(), ".local", "share", "runemark", "bindings");
}

function eventLogPath(binding?: Binding | null): string {
  return (
    binding?.eventLog ??
    process.env.RUNEMARK_ADAPTER_LOG ??
    join(homedir(), ".local", "share", "runemark", "adapter-events.jsonl")
  );
}

function logEvent(
  binding: Binding | null,
  event: string,
  sessionID: string,
  extra: Record<string, unknown> = {},
): void {
  try {
    const path = eventLogPath(binding);
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(
      path,
      `${JSON.stringify({ at: new Date().toISOString(), event, sessionId: sessionID, ...extra })}\n`,
      { mode: 0o600 },
    );
  } catch {
    // Logging is best effort and must never break a host session.
  }
}

function readBindingFile(sessionID: string): ResolvedBinding {
  const path = join(bindingDir(), `${encodeURIComponent(sessionID)}.json`);
  let raw = "";
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { binding: null };
    return { binding: null, error: errorMessage(error) };
  }
  try {
    const parsed = JSON.parse(raw) as Binding;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { binding: null, error: `invalid binding file ${path}` };
    }
    return { binding: parsed };
  } catch (error) {
    return { binding: null, error: errorMessage(error) };
  }
}

function envBinding(): Binding | null {
  const sessionKey = process.env.RUNEMARK_SESSION_KEY;
  const runId = process.env.RUNEMARK_RUN_ID;
  if (!sessionKey && !runId) return null;
  return {
    url: process.env.RUNEMARK_URL ?? "http://127.0.0.1:7878",
    token: process.env.RUNEMARK_TOKEN,
    cli: process.env.RUNEMARK_CLI ?? "runemark",
    skillDir: process.env.RUNEMARK_SKILL_DIR,
    sessionKey,
    hostRef: process.env.RUNEMARK_HOST ?? "opencode",
    briefId: process.env.RUNEMARK_BRIEF_ID ?? null,
    runId: runId ?? null,
    eventLog:
      process.env.RUNEMARK_ADAPTER_LOG ??
      join(homedir(), ".local", "share", "runemark", "adapter-events.jsonl"),
  };
}

function resolveBinding(sessionID: string): ResolvedBinding {
  const fromFile = readBindingFile(sessionID);
  if (fromFile.error || fromFile.binding) return fromFile;
  return { binding: envBinding() };
}

function cliEnv(binding: Binding): Record<string, string | undefined> {
  let token = binding.token;
  if (binding.tokenFile) {
    try {
      token = readFileSync(binding.tokenFile, "utf8").trim();
    } catch (error) {
      throw new Error(`cannot read agent token ${binding.tokenFile}: ${errorMessage(error)}`);
    }
  }
  if (!token) throw new Error("missing agent token for runemark binding");
  const env: Record<string, string | undefined> = {
    ...process.env,
    RUNEMARK_URL: binding.url ?? process.env.RUNEMARK_URL ?? "http://127.0.0.1:7878",
    RUNEMARK_TOKEN: token,
    RUNEMARK_HOST: binding.hostRef ?? process.env.RUNEMARK_HOST ?? "opencode",
  };
  if (binding.cli) env.RUNEMARK_CLI = binding.cli;
  if (binding.skillDir) env.RUNEMARK_SKILL_DIR = binding.skillDir;
  if (binding.briefId) env.RUNEMARK_BRIEF_ID = binding.briefId;
  if (binding.runId) env.RUNEMARK_RUN_ID = binding.runId;
  return env;
}

export default {
  id: "runemark",
  server: async () => ({}),
  setup(ctx: any) {
    const attached = new Map<string, string>();
    const cleaned = new Set<string>();
    const contextLogged = new Set<string>();

    function signatureOf(binding: Binding): string {
      return [
        binding.cli ?? "",
        binding.url ?? "",
        binding.sessionKey ?? "",
        binding.runId ?? "",
        binding.hostRef ?? "",
        binding.eventLog ?? "",
      ].join("|");
    }

    function ensureAttached(sessionID: string, binding: Binding): string {
      const cli = binding.cli ?? process.env.RUNEMARK_CLI ?? "runemark";
      const hostRef = binding.hostRef ?? process.env.RUNEMARK_HOST ?? "opencode";
      const signature = signatureOf(binding);
      if (attached.get(sessionID) === signature) return "";
      try {
        const env = cliEnv(binding);
        if (binding.sessionKey) {
          execFileSync(cli, ["session", "attach", "--key", binding.sessionKey, "--session", sessionID, "--host-ref", hostRef], {
            env,
            stdio: "ignore",
          });
        }
        if (binding.runId) {
          execFileSync(cli, ["attach", "--run", binding.runId, "--session", sessionID, "--host-ref", hostRef], {
            env,
            stdio: "ignore",
          });
        }
        attached.set(sessionID, signature);
        logEvent(binding, "attach_ok", sessionID, {
          hostRef,
          url: binding.url ?? null,
          runId: binding.runId ?? null,
        });
        return "";
      } catch (error) {
        attached.delete(sessionID);
        logEvent(binding, "attach_error", sessionID, {
          hostRef,
          url: binding.url ?? null,
          runId: binding.runId ?? null,
          error: errorMessage(error).slice(0, 500),
        });
        return errorMessage(error);
      }
    }

    function readContext(sessionID: string, binding: Binding): string {
      const cli = binding.cli ?? process.env.RUNEMARK_CLI ?? "runemark";
      const env = cliEnv(binding);
      if (binding.sessionKey) {
        const args = ["context", "--key", binding.sessionKey, "--session", sessionID];
        if (binding.runId) args.push("--run", binding.runId);
        return execFileSync(cli, args, { env, encoding: "utf8" }).trim();
      }
      if (binding.runId) {
        return execFileSync(cli, ["context", "--run", binding.runId], { env, encoding: "utf8" }).trim();
      }
      return "";
    }

    ctx.session.hook("prompt", async (event: any) => {
      const sessionID = event?.sessionID;
      if (!sessionID) return;
      const resolved = resolveBinding(sessionID);
      if (!resolved.binding || resolved.error) return;
      ensureAttached(sessionID, resolved.binding);
      if (!cleaned.has(sessionID)) {
        // Drop any instruction entry written by an older plugin version so the
        // session never sees two runemark context blocks.
        try {
          await ctx.session.instructions.entry.remove({ sessionID, key: "runemark" });
        } catch {
          // Ignore.
        }
        cleaned.add(sessionID);
      }
    });

    // The context hook runs for every model call, including tool-driven
    // continuations, so phase, verify items and next action stay fresh.
    ctx.session.hook("context", async (event: any) => {
      const sessionID = event?.sessionID;
      if (!sessionID) return;
      const resolved = resolveBinding(sessionID);
      if (!resolved.binding && !resolved.error) return;
      if (resolved.error || !resolved.binding) {
        const message = `Runemark attach failed: ${resolved.error ?? "missing binding"}. Do not use runemark tools; report to the human.`;
        logEvent(null, "attach_error", sessionID, { error: (resolved.error ?? "missing binding").slice(0, 500) });
        event.system.push({ type: "text", text: message });
        return;
      }
      const binding = resolved.binding;
      const attachError = ensureAttached(sessionID, binding);
      let value = "";
      if (attachError) {
        value = `Runemark attach failed: ${attachError}. Do not use runemark tools; report to the human.`;
      } else {
        try {
          value = readContext(sessionID, binding);
          const logKey = `${sessionID}|${signatureOf(binding)}`;
          if (!contextLogged.has(logKey)) {
            contextLogged.add(logKey);
            logEvent(binding, "context_ok", sessionID, {
              hostRef: binding.hostRef ?? process.env.RUNEMARK_HOST ?? "opencode",
              url: binding.url ?? null,
              runId: binding.runId ?? null,
            });
          }
        } catch (error) {
          logEvent(binding, "context_error", sessionID, {
            hostRef: binding.hostRef ?? process.env.RUNEMARK_HOST ?? "opencode",
            url: binding.url ?? null,
            runId: binding.runId ?? null,
            error: errorMessage(error).slice(0, 500),
          });
          value = `Runemark pointer failed: ${errorMessage(error)}. Do not use runemark tools; report to the human.`;
        }
      }
      if (value) event.system.push({ type: "text", text: value });
    });
  },
};
