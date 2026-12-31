import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "./helpers.ts";
import {
  addAgentJournal,
  editBriefByHuman,
  startRun,
  submitBrief,
  transitionVerify,
  wrapRun,
} from "../src/state/machine.ts";
import {
  createBrief,
  listVerifyByBrief,
  updateVerifyItem,
} from "../src/store/queries.ts";
import {
  OPEN_VERIFY_LIMIT,
  pointerForRun,
  pointerStateForBrief,
  pointerStateForProject,
  pointerStateForRun,
} from "../src/pointer.ts";

describe("pointer", () => {
  it("names the phase, verify item ids and state-derived next action through the run lifecycle", () => {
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
    expect(pointer).toContain(
      `Open verify: V1 chưa-làm (group: agent, itemId: ${agentItem.id}), V2 chưa-làm (group: human, itemId: ${humanItem.id}).`,
    );
    expect(pointer).toContain(`Next: work verify item V1 (itemId: ${agentItem.id})`);
    expect(pointer).not.toContain("call brief_get");
    expect(pointer).not.toContain("call run_get");
    expect(pointerStateForRun(db, run.id).phase).toBe("executing");

    transitionVerify(db, agentItem.id, "đạt", { evidence: "test green" }, agent);
    transitionVerify(db, humanItem.id, "chờ-human", { evidence: "check diff" }, agent);
    pointer = pointerForRun(db, run.id);
    expect(pointer).toContain("Phase: waiting-human.");
    expect(pointer).toContain(`Waiting human: V2 (itemId: ${humanItem.id}).`);
    expect(pointer).toContain("do not close human items yourself");
    expect(pointerStateForRun(db, run.id).phase).toBe("waiting-human");

    transitionVerify(db, humanItem.id, "đạt", { evidence: "human confirms", reason: "human checked" }, human);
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
    expect(pointer).toContain("Next: call wrap_request to close the run.");
    expect(pointerStateForRun(db, run.id).phase).toBe("wrapping");

    wrapRun(db, run.id, agent);
    pointer = pointerForRun(db, run.id);
    expect(pointer).toContain("Phase: done.");
    expect(pointer).toContain("outcome: wrapped.");
    expect(pointerStateForRun(db, run.id).phase).toBe("done");
  });

  it("AC-11 warns when the human edits the brief during an active run", () => {
    const { db, brief } = setup();
    const run = startRun(db, brief.id, human);
    expect(pointerForRun(db, run.id)).not.toContain("Brief changed after gate");

    editBriefByHuman(db, brief.id, { task: "changed task" }, "clarify scope", human);

    expect(pointerForRun(db, run.id)).toContain("Brief changed after gate");
  });

  it("tracks briefing review state new, submitted and changed", () => {
    const { db, project } = setup();
    const draft = createBrief(db, {
      projectId: project.id,
      slug: "draft-brief",
      task: "Draft the work",
      why: "Need a brief",
    });

    let state = pointerStateForBrief(db, draft.id);
    expect(state.phase).toBe("briefing");
    expect(state.text).toContain("Phase: briefing.");
    expect(state.text).toContain(`briefId: ${draft.id}`);
    expect(state.text).toContain("status: draft.");
    expect(state.text).toContain("Review state: new.");
    expect(state.text).toContain("protocols/briefing.md");
    expect(state.text).toContain("call brief_submit when ready");
    expect(state.text).not.toContain("call brief_get");

    submitBrief(db, draft.id, agent);
    state = pointerStateForBrief(db, draft.id);
    expect(state.text).toContain("Review state: submitted.");
    expect(state.text).toContain("Waiting for human review and approval.");
    expect(state.text).not.toContain("call brief_submit");

    editBriefByHuman(db, draft.id, { task: "Changed draft task" }, "clarify scope", human);
    state = pointerStateForBrief(db, draft.id);
    expect(state.text).toContain("Review state: changed.");
    expect(state.text).toContain("Brief changed after submission; status is draft.");
    expect(state.text).toContain("Tell the human to review and approve before continuing.");

    const projectPointer = pointerStateForProject(db, project.id);
    expect(projectPointer.phase).toBe("briefing");
    expect(projectPointer.text).toContain(`projectId: ${project.id}`);
    expect(projectPointer.text).toContain("No brief bound to this session yet.");
    expect(projectPointer.text).toContain("read the repo and seed");
    expect(projectPointer.text).toContain("brief_create");
    expect(projectPointer.text).toContain("brief_submit");
  });

  it("limits open verify items and separates locked items", () => {
    const items = Array.from({ length: OPEN_VERIFY_LIMIT + 2 }, (_, index) => ({
      code: `V${index + 1}`,
      group: "agent" as const,
      text: `item ${index + 1}`,
    }));
    const { db, brief } = setup(items);
    const run = startRun(db, brief.id, human);
    const created = listVerifyByBrief(db, brief.id);

    let pointer = pointerForRun(db, run.id);
    expect(pointer).toContain("(+2 more; call brief_get for all open items).");
    expect(pointer).not.toContain("V6 chưa-làm");
    expect(pointer).toContain(`Next: work verify item V1 (itemId: ${created[0].id})`);

    updateVerifyItem(db, created[0].id, { lockedAt: new Date().toISOString() });
    pointer = pointerForRun(db, run.id);
    expect(pointer).toContain(`Locked verify: V1 (itemId: ${created[0].id}).`);
    expect(pointer).toContain(`Next: ask the human to unlock V1 (itemId: ${created[0].id}); do not call verify_update on locked items.`);
    expect(pointer).not.toContain("Open verify: V1 chưa-làm");
  });

  it("derives wrapping next action from dry-run wrap issues", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "check" }]);
    const run = startRun(db, brief.id, human);
    const [item] = listVerifyByBrief(db, brief.id);
    transitionVerify(db, item.id, "đạt", { evidence: "test green" }, agent);

    let pointer = pointerForRun(db, run.id);
    expect(pointer).toContain("Phase: wrapping.");
    expect(pointer).toContain("Wrap issues:");
    expect(pointer).toContain("journal_empty (needs_user)");
    expect(pointer).toContain("Next: add an agent journal entry with journal_add, or ask the human to declare the run empty.");
    expect(pointer).not.toContain("Next: call wrap_request");
    expect(pointer).not.toContain("wrap_rejected");

    addAgentJournal(
      db,
      {
        briefId: brief.id,
        runId: run.id,
        type: "decision",
        refs: ["src/app.ts:1"],
        decision: "keep approach",
        why: "already works",
        rejected: "rewrite",
      },
      agent,
    );
    updateVerifyItem(db, item.id, { evidence: "" });
    pointer = pointerForRun(db, run.id);
    expect(pointer).toContain("verify_evidence_missing (self_fixable");
    expect(pointer).toContain("Next: add evidence for V1 verify_evidence_missing");
    expect(pointer).not.toContain("Next: call wrap_request");

    updateVerifyItem(db, item.id, { evidence: "test green", lockedAt: new Date().toISOString() });
    pointer = pointerForRun(db, run.id);
    expect(pointer).toContain("verify_locked (needs_user");
    expect(pointer).toContain("Next: ask the human to resolve");
    expect(pointer).not.toContain("Next: call wrap_request");
  });
});
