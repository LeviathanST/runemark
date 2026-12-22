import { execFileSync } from "node:child_process";

// OpenCode plugin. It binds the current session to a runemark run and injects
// a fresh phase-aware context block before every model call.
export default {
  id: "runemark",
  server: async () => ({}),
  setup(ctx: any) {
    const runId = process.env.RUNEMARK_RUN_ID;
    if (!runId) return;
    const cli = process.env.RUNEMARK_CLI ?? "runemark";
    const attached = new Set<string>();
    const cleaned = new Set<string>();

    function ensureAttached(sessionID: string): void {
      if (attached.has(sessionID)) return;
      try {
        execFileSync(cli, ["attach", "--run", runId, "--session", sessionID], {
          env: process.env,
          stdio: "ignore",
        });
        attached.add(sessionID);
      } catch {
        // The run may already be closed or the CLI missing. The context block
        // still reports the current state if the pointer command works.
      }
    }

    function readPointer(): string {
      try {
        return execFileSync(cli, ["pointer", "--run", runId], {
          env: process.env,
          encoding: "utf8",
        }).trim();
      } catch {
        return "";
      }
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
    // continuations, so the phase and open items stay fresh in long turns.
    ctx.session.hook("context", async (event: any) => {
      const sessionID = event?.sessionID;
      if (!sessionID) return;
      ensureAttached(sessionID);
      const value = readPointer();
      if (value) event.system.push({ type: "text", text: value });
    });
  },
};
