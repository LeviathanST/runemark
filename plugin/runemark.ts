import { execFileSync } from "node:child_process";

// OpenCode plugin. It binds the host session and injects the host-neutral
// Runemark context (hard rules, phase protocol, pointer) before every model call.
export default {
  id: "runemark",
  server: async () => ({}),
  setup(ctx: any) {
    const runId = process.env.RUNEMARK_RUN_ID;
    const sessionKey = process.env.RUNEMARK_SESSION_KEY;
    if (!runId && !sessionKey) return;
    const cli = process.env.RUNEMARK_CLI ?? "runemark";
    const hostRef = process.env.RUNEMARK_HOST ?? "opencode";
    const attached = new Set<string>();
    const cleaned = new Set<string>();

    function errorMessage(error: unknown): string {
      return error instanceof Error ? error.message : String(error);
    }

    function ensureAttached(sessionID: string): string {
      if (attached.has(sessionID)) return "";
      try {
        if (sessionKey) {
          execFileSync(cli, ["session", "attach", "--key", sessionKey, "--session", sessionID, "--host-ref", hostRef], {
            env: process.env,
            stdio: "ignore",
          });
        }
        if (runId) {
          execFileSync(cli, ["attach", "--run", runId, "--session", sessionID, "--host-ref", hostRef], {
            env: process.env,
            stdio: "ignore",
          });
        }
        attached.add(sessionID);
        return "";
      } catch (error) {
        return errorMessage(error);
      }
    }

    function readContext(sessionID: string): string {
      if (sessionKey) {
        const args = ["context", "--key", sessionKey, "--session", sessionID];
        if (runId) args.push("--run", runId);
        return execFileSync(cli, args, { env: process.env, encoding: "utf8" }).trim();
      }
      if (runId) {
        return execFileSync(cli, ["context", "--run", runId], { env: process.env, encoding: "utf8" }).trim();
      }
      return "";
    }

    ctx.session.hook("prompt", async (event: any) => {
      const sessionID = event?.sessionID;
      if (!sessionID) return;
      ensureAttached(sessionID);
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
      const attachError = ensureAttached(sessionID);
      let value = "";
      if (attachError) {
        value = `Runemark attach failed: ${attachError}. Do not use runemark tools; report to the human.`;
      } else {
        try {
          value = readContext(sessionID);
        } catch (error) {
          value = `Runemark pointer failed: ${errorMessage(error)}. Do not use runemark tools; report to the human.`;
        }
      }
      if (value) event.system.push({ type: "text", text: value });
    });
  },
};
