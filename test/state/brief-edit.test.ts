import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import { startRun, updateBrief } from "../../src/state/machine.ts";
import { listJournalByRun } from "../../src/store/queries.ts";

describe("brief editing", () => {
  it("AC-4 moves a ready brief back to draft when no run is active", () => {
    const { db, brief } = setup();
    const updated = updateBrief(db, brief.id, { task: "new task" }, human);
    expect(updated.status).toBe("draft");
    expect(updated.readyAt).toBeNull();
  });

  it("AC-5 requires a reason while a run is active and records the change", () => {
    const { db, brief } = setup();
    const run = startRun(db, brief.id, human);

    expect(() => updateBrief(db, brief.id, { task: "changed" }, agent)).toThrow("requires a reason");

    updateBrief(db, brief.id, { task: "changed" }, agent, "new evidence");

    const entries = listJournalByRun(db, run.id).filter((entry) => entry.type === "brief_changed");
    expect(entries).toHaveLength(1);
    expect(entries[0].origin).toBe("agent");
    expect(entries[0].decision).toBe("new evidence");
  });
});
