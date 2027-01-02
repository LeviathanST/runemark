import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import { approveBrief, editBriefByHuman, submitBrief } from "../../src/state/machine.ts";
import { createBrief, getBrief } from "../../src/store/queries.ts";
import { briefReviewState } from "../../src/sessions.ts";
import { callTool } from "../../src/mcp/tools.ts";

describe("brief submission and review state", () => {
  it("tracks new, submitted and changed after submission", () => {
    const { db, project } = setup();
    const draft = createBrief(db, {
      projectId: project.id,
      slug: "submit-state",
      task: "Task",
      why: "Check submit state",
    });
    expect(briefReviewState(getBrief(db, draft.id)!)).toBe("new");

    const submitted = submitBrief(db, draft.id, agent);
    expect(submitted.submittedAt).toBeTruthy();
    expect(briefReviewState(submitted)).toBe("submitted");

    const changed = editBriefByHuman(db, draft.id, { task: "Changed task" }, "scope changed", human);
    expect(briefReviewState(changed)).toBe("changed");

    const resubmitted = submitBrief(db, draft.id, agent);
    expect(briefReviewState(resubmitted)).toBe("submitted");
  });

  it("brief_submit records submitted_at through MCP and approve sets it when missing", () => {
    const { db, project } = setup();
    const draft = createBrief(db, {
      projectId: project.id,
      slug: "mcp-submit",
      task: "Task",
      why: "Check MCP submit",
    });
    const result = callTool(
      db,
      agent,
      "brief_submit",
      { briefId: draft.id },
      { projectId: project.id, briefId: draft.id, runId: null, phase: "briefing", source: "env" },
    ) as {
      status: string;
      message: string;
    };
    expect(result.status).toBe("needs_user");
    expect(result.message).toContain("Ask the human to approve");
    expect(getBrief(db, draft.id)!.submittedAt).toBeTruthy();

    const secondDraft = createBrief(db, {
      projectId: project.id,
      slug: "approve-sets-submit",
      task: "Task",
      why: "Approve without submit",
    });
    const approved = approveBrief(db, secondDraft.id, human);
    expect(approved.status).toBe("ready");
    expect(approved.submittedAt).toBeTruthy();
    expect(briefReviewState(approved)).toBeNull();
  });

  it("rejects submit from a non-draft or human actor", () => {
    const { db, project, brief } = setup();
    expect(() => submitBrief(db, brief.id, agent)).toThrow("Only a draft brief");
    const draft = createBrief(db, {
      projectId: project.id,
      slug: "human-submit",
      task: "Task",
      why: "Human cannot submit",
    });
    expect(() => submitBrief(db, draft.id, human)).toThrow("Only the agent can submit");
  });
});
