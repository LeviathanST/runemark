import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import { startRun, updateBrief } from "../../src/state/machine.ts";

describe("brief snapshot", () => {
  it("AC-3 keeps the gate snapshot after the brief changes during a run", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "works" }]);
    const run = startRun(db, brief.id, human);
    const before = JSON.parse(run.briefSnapshot) as { task: string; verify: { code: string }[] };
    expect(before.task).toBe("Do the thing");
    expect(before.verify.map((item) => item.code)).toEqual(["V1"]);

    updateBrief(db, brief.id, { task: "Changed during the run" }, agent, "scope changed");

    const stored = JSON.parse(run.briefSnapshot) as { task: string };
    expect(stored.task).toBe("Do the thing");
  });
});
