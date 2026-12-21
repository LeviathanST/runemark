import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "./helpers.ts";
import { addAgentJournal, startRun, transitionVerify, wrapRun } from "../src/state/machine.ts";
import { listVerifyByBrief } from "../src/store/queries.ts";
import { pointerForRun } from "../src/pointer.ts";

describe("pointerForRun", () => {
  it("names the phase, ids and next action through the run lifecycle", () => {
    const { db, brief } = setup([
      { code: "V1", group: "agent", text: "works" },
      { code: "V2", group: "human", text: "human accepts" },
    ]);
    const run = startRun(db, brief.id, human);
    const [agentItem, humanItem] = listVerifyByBrief(db, brief.id);

    let pointer = pointerForRun(db, run.id);
    expect(pointer).toContain("Phase: executing.");
    expect(pointer).toContain(`briefId: ${brief.id}`);
    expect(pointer).toContain(`runId: ${run.id}`);
    expect(pointer).toContain("protocols/executing.md");
    expect(pointer).toContain("Open verify: V1 chưa-làm, V2 chưa-làm.");

    transitionVerify(db, agentItem.id, "đạt", { evidence: "test green" }, agent);
    transitionVerify(db, humanItem.id, "chờ-human", { evidence: "check diff" }, agent);
    pointer = pointerForRun(db, run.id);
    expect(pointer).toContain("Phase: waiting-human.");
    expect(pointer).toContain("Waiting human: V2.");
    expect(pointer).toContain("do not close human items yourself");

    transitionVerify(db, humanItem.id, "đạt", { evidence: "human confirms" }, human);
    addAgentJournal(
      db,
      {
        briefId: brief.id,
        runId: run.id,
        type: "decision",
        refs: ["src/store/db.ts:1"],
        decision: "keep SQLite",
        why: "single writer",
        rejected: "JSON file",
      },
      agent,
    );
    pointer = pointerForRun(db, run.id);
    expect(pointer).toContain("Phase: wrapping.");
    expect(pointer).toContain("protocols/wrapping.md");

    wrapRun(db, run.id, agent);
    pointer = pointerForRun(db, run.id);
    expect(pointer).toContain("Phase: done.");
    expect(pointer).toContain("outcome: wrapped.");
  });
});
