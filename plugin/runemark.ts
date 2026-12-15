// OpenCode plugin. It binds the current pane session to a runemark run and
// injects a short pointer on every model call. It does nothing outside a run.
export const RunemarkPlugin = async ({ $ }: any) => {
  const runId = process.env.RUNEMARK_RUN_ID;
  if (!runId) return {};
  const cli = process.env.RUNEMARK_CLI ?? "runemark";

  return {
    event: async ({ event }: any) => {
      if (event.type === "session.created") {
        await $`${cli} attach --run ${runId} --session ${event.sessionID}`.quiet();
      }
    },

    "experimental.chat.system.transform": async (_input: any, output: any) => {
      const { stdout } = await $`${cli} pointer --run ${runId}`.quiet();
      const text = stdout.toString().trim();
      if (text) output.system.push(text);
    },
  };
};
