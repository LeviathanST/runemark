import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import {
  addAgentJournal,
  startRun,
  transitionVerify,
  unlockVerifyItem,
  wrapRun,
} from "../../src/state/machine.ts";
import { StateError } from "../../src/state/errors.ts";
import {
  createVerifyItem,
  getVerifyItem,
  listJournalByRun,
  listVerifyByBrief,
  updateVerifyItem,
} from "../../src/store/queries.ts";
import { callTool, tools } from "../../src/mcp/tools.ts";

function expectStateError(fn: () => unknown): StateError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(StateError);
    return error as StateError;
  }
  throw new Error("expected StateError");
}

function addJournal(db: Parameters<typeof addAgentJournal>[0], briefId: string, runId: string): void {
  addAgentJournal(
    db,
    {
      briefId,
      runId,
      type: "constraint",
      refs: ["src/app.ts:1"],
      decision: "Keep the change small",
      why: "The check is bounded",
      rejected: "Broad refactor",
    },
    agent,
  );
}

describe("wrap contract hardening", () => {
  it("AC-1 and AC-2 require evidence for đạt in both groups", () => {
    const { db, brief } = setup([
      { code: "V1", group: "agent", text: "agent check" },
      { code: "V2", group: "human", text: "human check" },
    ]);
    const run = startRun(db, brief.id, human);
    const [agentItem, humanItem] = listVerifyByBrief(db, brief.id);

    const missingAgent = expectStateError(() => transitionVerify(db, agentItem.id, "đạt", {}, agent));
    expect(missingAgent.code).toBe("evidence_required");
    expect(missingAgent.kind).toBe("self_fixable");
    expect(getVerifyItem(db, agentItem.id)?.state).toBe("chưa-làm");
    expect(getVerifyItem(db, agentItem.id)?.evidence).toBe("");

    const passed = transitionVerify(db, agentItem.id, "đạt", { evidence: "test green" }, agent);
    expect(passed.state).toBe("đạt");
    expect(passed.evidence).toBe("test green");

    transitionVerify(db, humanItem.id, "chờ-human", { evidence: "diff ready" }, agent);
    const missingHuman = expectStateError(() => transitionVerify(db, humanItem.id, "đạt", {}, human));
    expect(missingHuman.code).toBe("evidence_required");
    expect(missingHuman.kind).toBe("self_fixable");

    const closed = transitionVerify(
      db,
      humanItem.id,
      "đạt",
      { evidence: "human confirms", reason: "human checked" },
      human,
    );
    expect(closed.state).toBe("đạt");
    expect(run.id).toBeTruthy();
  });

  it("AC-3 and AC-4 classify issues and lock only needs_user items", () => {
    const { db, brief } = setup();
    const run = startRun(db, brief.id, human);
    const unfinished = createVerifyItem(db, {
      briefId: brief.id,
      code: "V1",
      group: "agent",
      text: "unfinished",
    });
    const waiting = createVerifyItem(db, {
      briefId: brief.id,
      code: "V2",
      group: "human",
      text: "waiting",
      state: "chờ-human",
    });
    const missingReason = createVerifyItem(db, {
      briefId: brief.id,
      code: "V3",
      group: "agent",
      text: "missing reason",
      state: "chưa-kiểm",
    });
    const unconfirmed = createVerifyItem(db, {
      briefId: brief.id,
      code: "V4",
      group: "human",
      text: "unconfirmed",
      state: "chưa-kiểm",
    });
    updateVerifyItem(db, unconfirmed.id, { reason: "not checked by human" });
    const legacyGreen = createVerifyItem(db, {
      briefId: brief.id,
      code: "V5",
      group: "agent",
      text: "legacy green",
      state: "đạt",
    });

    const error = expectStateError(() => wrapRun(db, run.id, agent));
    const byCode = new Map(error.issues.map((issue) => [issue.code, issue]));
    expect(byCode.get("verify_unfinished")?.kind).toBe("needs_user");
    expect(byCode.get("verify_waiting_human")?.kind).toBe("needs_user");
    expect(byCode.get("verify_human_unconfirmed")?.kind).toBe("needs_user");
    expect(byCode.get("verify_reason_missing")?.kind).toBe("needs_user");
    expect(byCode.get("journal_empty")?.kind).toBe("needs_user");
    expect(byCode.get("verify_evidence_missing")?.kind).toBe("self_fixable");

    expect(getVerifyItem(db, unfinished.id)?.lockedAt).not.toBeNull();
    expect(getVerifyItem(db, missingReason.id)?.lockedAt).not.toBeNull();
    expect(getVerifyItem(db, waiting.id)?.lockedAt).toBeNull();
    expect(getVerifyItem(db, unconfirmed.id)?.lockedAt).toBeNull();
    expect(getVerifyItem(db, legacyGreen.id)?.lockedAt).toBeNull();
  });

  it("AC-12 never locks human items and words human issues around the verdict", () => {
    const { db, brief } = setup();
    const run = startRun(db, brief.id, human);
    const legacyHuman = createVerifyItem(db, {
      briefId: brief.id,
      code: "V1",
      group: "human",
      text: "legacy locked human item",
      state: "chờ-human",
    });
    updateVerifyItem(db, legacyHuman.id, { lockedAt: "2026-12-22T15:00:00.000Z" });
    const unconfirmed = createVerifyItem(db, {
      briefId: brief.id,
      code: "V2",
      group: "human",
      text: "closed without human",
      state: "chưa-kiểm",
    });
    updateVerifyItem(db, unconfirmed.id, { reason: "human has not checked" });
    const freshHuman = createVerifyItem(db, {
      briefId: brief.id,
      code: "V3",
      group: "human",
      text: "new waiting item",
      state: "chờ-human",
    });
    const agentItem = createVerifyItem(db, {
      briefId: brief.id,
      code: "V4",
      group: "agent",
      text: "agent item",
    });

    const error = expectStateError(() => wrapRun(db, run.id, agent));
    expect(error.issues.some((issue) => issue.code === "verify_locked")).toBe(false);
    const waitingIssue = error.issues.find(
      (issue) => issue.code === "verify_waiting_human" && issue.itemId === freshHuman.id,
    );
    expect(waitingIssue?.message).toBe("V3 is waiting for the human verdict in the panel");
    const unconfirmedIssue = error.issues.find((issue) => issue.code === "verify_human_unconfirmed");
    expect(unconfirmedIssue?.message).toBe("V2 needs the human to choose a verdict in the panel");

    expect(getVerifyItem(db, legacyHuman.id)?.lockedAt).toBe("2026-12-22T15:00:00.000Z");
    expect(getVerifyItem(db, freshHuman.id)?.lockedAt).toBeNull();
    expect(getVerifyItem(db, unconfirmed.id)?.lockedAt).toBeNull();
    expect(getVerifyItem(db, agentItem.id)?.lockedAt).not.toBeNull();
  });

  it("AC-5 and AC-6 reject locked updates and keep the run open", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "works" }]);
    const run = startRun(db, brief.id, human);
    const item = listVerifyByBrief(db, brief.id)[0];

    expectStateError(() => wrapRun(db, run.id, agent));
    const locked = getVerifyItem(db, item.id);
    expect(locked?.lockedAt).not.toBeNull();

    const updateError = expectStateError(() =>
      transitionVerify(db, item.id, "đạt", { evidence: "test green" }, agent),
    );
    expect(updateError.code).toBe("verify_locked");
    expect(updateError.kind).toBe("needs_user");
    expect(getVerifyItem(db, item.id)?.state).toBe("chưa-làm");

    const wrapError = expectStateError(() => wrapRun(db, run.id, agent));
    expect(wrapError.issues.some((issue) => issue.code === "verify_locked" && issue.kind === "needs_user")).toBe(
      true,
    );
    expect(db.query("SELECT outcome FROM runs WHERE id = ?").get(run.id)).toEqual({ outcome: null });
  });

  it("AC-7 and AC-8 require human unlock with reason, then allow agent update", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "works" }]);
    const run = startRun(db, brief.id, human);
    const item = listVerifyByBrief(db, brief.id)[0];
    expectStateError(() => wrapRun(db, run.id, agent));

    const agentUnlock = expectStateError(() => unlockVerifyItem(db, item.id, "let me retry", agent));
    expect(agentUnlock.code).toBe("human_only");
    expect(agentUnlock.kind).toBe("needs_user");

    const noReason = expectStateError(() => unlockVerifyItem(db, item.id, "  ", human));
    expect(noReason.code).toBe("reason_required");
    expect(noReason.kind).toBe("needs_user");

    const unlocked = unlockVerifyItem(db, item.id, "retry after the human review", human);
    expect(unlocked.lockedAt).toBeNull();
    expect(unlocked.state).toBe("chưa-làm");
    const journal = listJournalByRun(db, run.id);
    expect(journal.some((entry) => entry.type === "verify_unlocked" && entry.origin === "human")).toBe(true);

    const updated = transitionVerify(db, item.id, "đạt", { evidence: "test green" }, agent);
    expect(updated.state).toBe("đạt");
  });

  it("AC-9 rejects declareEmpty from agent, removes it from MCP schema, and allows human", () => {
    const wrapTool = tools.find((tool) => tool.name === "wrap_request");
    expect(wrapTool?.inputSchema.properties).not.toHaveProperty("declareEmpty");

    const first = setup();
    const run = startRun(first.db, first.brief.id, human);
    const agentError = expectStateError(() => wrapRun(first.db, run.id, agent, { declareEmpty: true }));
    expect(agentError.code).toBe("human_only");
    expect(agentError.kind).toBe("needs_user");
    const mcpError = callTool(
      first.db,
      agent,
      "wrap_request",
      { runId: run.id },
      { projectId: first.project.id, briefId: first.brief.id, runId: run.id, phase: "run", source: "env" },
    ) as {
      ok: boolean;
      code: string;
      kind: string;
      message: string;
    };
    expect(mcpError.ok).toBe(false);
    expect(mcpError.code).toBe("journal_empty");
    expect(mcpError.kind).toBe("needs_user");
    expect(mcpError.message.length).toBeGreaterThan(0);

    const second = setup();
    const humanRun = startRun(second.db, second.brief.id, human);
    const wrapped = wrapRun(second.db, humanRun.id, human, { declareEmpty: true });
    expect(wrapped.outcome).toBe("wrapped");
    expect(listJournalByRun(second.db, humanRun.id).some((entry) => entry.type === "wrap_declared_empty" && entry.origin === "human")).toBe(true);
  });

  it("AC-10 rejects human declareEmpty when the run already has an agent journal", () => {
    const { db, brief } = setup();
    const run = startRun(db, brief.id, human);
    addJournal(db, brief.id, run.id);
    const error = expectStateError(() => wrapRun(db, run.id, human, { declareEmpty: true }));
    expect(error.code).toBe("journal_not_empty");
    expect(error.kind).toBe("needs_user");
    expect(listJournalByRun(db, run.id).some((entry) => entry.type === "wrap_declared_empty")).toBe(false);
  });
});
