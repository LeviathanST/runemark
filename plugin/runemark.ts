import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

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
};

type ResolvedBinding = { binding: Binding | null; error?: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function bindingDir(): string {
  return process.env.RUNEMARK_BINDING_DIR ?? join(homedir(), ".local", "share", "runemark", "bindings");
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

    function ensureAttached(sessionID: string, binding: Binding): string {
      const cli = binding.cli ?? process.env.RUNEMARK_CLI ?? "runemark";
      const hostRef = binding.hostRef ?? process.env.RUNEMARK_HOST ?? "opencode";
      const signature = [cli, binding.url ?? "", binding.sessionKey ?? "", binding.runId ?? "", hostRef].join("|");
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
        return "";
      } catch (error) {
        attached.delete(sessionID);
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
      if (!resolved.binding) return;
      if (!resolved.error) ensureAttached(sessionID, resolved.binding);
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
      if (!resolved.binding) return;
      const attachError = resolved.error ?? ensureAttached(sessionID, resolved.binding);
      let value = "";
      if (attachError) {
        value = `Runemark attach failed: ${attachError}. Do not use runemark tools; report to the human.`;
      } else {
        try {
          value = readContext(sessionID, resolved.binding);
        } catch (error) {
          value = `Runemark pointer failed: ${errorMessage(error)}. Do not use runemark tools; report to the human.`;
        }
      }
      if (value) event.system.push({ type: "text", text: value });
    });
  },
};
