import { execFileSync } from "node:child_process";

// OpenCode V2 plugin. It binds the current session to a runemark run on the
// first prompt and refreshes a short pointer in the session instructions.
export default {
  id: "runemark",
  server: async () => ({}),
  setup(ctx: any) {
    const runId = process.env.RUNEMARK_RUN_ID;
    if (!runId) return;
    const cli = process.env.RUNEMARK_CLI ?? "runemark";
    const attached = new Set<string>();

    ctx.session.hook("prompt", async (event: any) => {
      const sessionID = event?.sessionID;
      if (!sessionID) return;

      try {
        if (!attached.has(sessionID)) {
          execFileSync(cli, ["attach", "--run", runId, "--session", sessionID], {
            env: process.env,
            stdio: "ignore",
          });
          attached.add(sessionID);
        }

        const pointer = execFileSync(cli, ["pointer", "--run", runId], {
          env: process.env,
          encoding: "utf8",
        }).trim();

        if (pointer) {
          await ctx.session.instructions.entry.put({ sessionID, key: "runemark", value: pointer });
        } else {
          await ctx.session.instructions.entry.remove({ sessionID, key: "runemark" });
        }
      } catch {
        // The run may be closed or the CLI missing. Leave the prompt alone.
      }
    });
  },
};
