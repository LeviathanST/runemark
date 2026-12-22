import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import { addAgentJournal, startRun, transitionVerify, wrapRun } from "../../src/state/machine.ts";
import { listJournalByRun, listVerifyByBrief } from "../../src/store/queries.ts";

describe("wrap", () => {
  it("AC-9 refuses an unfinished verify item with a structured issue", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "works" }]);
    const run = startRun(db, brief.id, human);

    try {
      wrapRun(db, run.id, agent);
      throw new Error("expected wrap to fail");
    } catch (error) {
      const issues = (error as { issues?: { code: string; kind: string; itemId?: string }[] }).issues;
      expect(issues?.[0].code).toBe("verify_unfinished");
      expect(issues?.[0].kind).toBe("needs_user");
      expect(issues?.[0].itemId).toBe(listVerifyByBrief(db, brief.id)[0].id);
    }
  });

  it("AC-10 refuses wrap without an agent journal entry, and AC-11 closes a complete run", () => {
    const { db, brief } = setup([
      { code: "V1", group: "agent", text: "works" },
      { code: "V2", group: "human", text: "human accepts" },
    ]);
    const run = startRun(db, brief.id, human);
    const [agentItem, humanItem] = listVerifyByBrief(db, brief.id);

    transitionVerify(db, agentItem.id, "đạt", { evidence: "test green" }, agent);
    transitionVerify(db, humanItem.id, "chờ-human", { evidence: "agent evidence" }, agent);
    transitionVerify(db, humanItem.id, "đạt", { evidence: "human confirms", reason: "human checked" }, human);

    expect(() => wrapRun(db, run.id, agent)).toThrow("No agent journal entry");

    addAgentJournal(
      db,
      {
        briefId: brief.id,
        runId: run.id,
        type: "decision",
        refs: ["src/store/runs.ts:1"],
        decision: "keep the snapshot at gate",
        why: "the approved contract must stay comparable",
        rejected: "snapshot at wrap",
        evidence: "test/store/snapshot.test.ts",
      },
      agent,
    );

    const wrapped = wrapRun(db, run.id, agent);
    expect(wrapped.outcome).toBe("wrapped");
    expect(wrapped.wrappedAt).not.toBeNull();
    expect(wrapped.verifyStates).toContain("V1");
    expect(listJournalByRun(db, run.id).some((entry) => entry.type === "run_wrapped")).toBe(true);
  });
});
