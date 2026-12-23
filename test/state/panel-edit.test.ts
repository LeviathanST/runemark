import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import { pointerForRun } from "../../src/pointer.ts";
import { openStore } from "../../src/store/db.ts";
import {
  createBrief,
  createProject,
  createVerifyItem,
  getBrief,
  getRun,
  getVerifyItem,
  listJournalByBrief,
  listJournalByRun,
  listVerifyByBrief,
  updateVerifyItem,
} from "../../src/store/queries.ts";
import {
  addVerifyItem,
  deleteVerifyItem,
  editBriefByHuman,
  editVerifyDefinition,
  startRun,
  transitionVerify,
  unlockVerifyItem,
} from "../../src/state/machine.ts";
import { StateError } from "../../src/state/errors.ts";
import type { VerifyGroup } from "../../src/types.ts";

function expectStateError(fn: () => unknown): StateError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(StateError);
    return error as StateError;
  }
  throw new Error("expected StateError");
}

function draftWith(verify: { code: string; group: VerifyGroup; text: string }[] = []) {
  const db = openStore();
  const project = createProject(db, { remote: "github.com/acme/panel", rootCommit: "root-1" });
  const brief = createBrief(db, {
    projectId: project.id,
    slug: "panel",
    task: "Panel task",
    why: "Panel reason",
  });
  for (const item of verify) createVerifyItem(db, { briefId: brief.id, ...item });
  return { db, project, brief };
}

describe("panel editing", () => {
  it("AC-5 requires a reason and a human actor for human edits", () => {
    const { db, brief } = draftWith([{ code: "V1", group: "agent", text: "one" }]);
    const item = listVerifyByBrief(db, brief.id)[0];

    for (const error of [
      expectStateError(() => editBriefByHuman(db, brief.id, { task: "x" }, "", human)),
      expectStateError(() => addVerifyItem(db, brief.id, { code: "V2", group: "agent", text: "two" }, " ", human)),
      expectStateError(() => editVerifyDefinition(db, item.id, { text: "x" }, "", human)),
      expectStateError(() => deleteVerifyItem(db, item.id, "", human)),
    ]) {
      expect(error.code).toBe("reason_required");
      expect(error.kind).toBe("needs_user");
    }
    expect(getBrief(db, brief.id)?.task).toBe("Panel task");
    expect(listVerifyByBrief(db, brief.id)).toHaveLength(1);
    expect(listJournalByBrief(db, brief.id).filter((entry) => entry.type === "brief_changed")).toHaveLength(0);

    expect(
      expectStateError(() => editBriefByHuman(db, brief.id, { task: "x" }, "reason", agent)).code,
    ).toBe("human_only");
    expect(
      expectStateError(() =>
        addVerifyItem(db, brief.id, { code: "V2", group: "agent", text: "two" }, "reason", agent),
      ).code,
    ).toBe("human_only");
    expect(
      expectStateError(() => editVerifyDefinition(db, item.id, { text: "x" }, "reason", agent)).code,
    ).toBe("human_only");
    expect(expectStateError(() => deleteVerifyItem(db, item.id, "reason", agent)).code).toBe("human_only");
  });

  it("AC-6 locks only agents; human edits locked items directly and clears the lock", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "one" }]);
    const run = startRun(db, brief.id, human);
    const item = listVerifyByBrief(db, brief.id)[0];
    updateVerifyItem(db, item.id, { lockedAt: new Date().toISOString() });

    expect(
      expectStateError(() => transitionVerify(db, item.id, "đạt", { evidence: "ok" }, agent)).code,
    ).toBe("verify_locked");

    const humanUpdate = transitionVerify(
      db,
      item.id,
      "đạt",
      { evidence: "ok", reason: "human override" },
      human,
    );
    expect(humanUpdate.state).toBe("đạt");
    expect(humanUpdate.lockedAt).toBeNull();
    expect(listJournalByRun(db, run.id).some((entry) => entry.type === "verify_changed")).toBe(true);

    updateVerifyItem(db, item.id, { lockedAt: new Date().toISOString() });
    const edited = editVerifyDefinition(db, item.id, { text: "fixed" }, "reason", human);
    expect(edited.text).toBe("fixed");
    expect(edited.lockedAt).toBeNull();

    updateVerifyItem(db, item.id, { lockedAt: new Date().toISOString() });
    const unlocked = unlockVerifyItem(db, item.id, "retry after review", human);
    expect(unlocked.lockedAt).toBeNull();

    updateVerifyItem(db, item.id, { lockedAt: new Date().toISOString() });
    deleteVerifyItem(db, item.id, "remove locked item", human);
    expect(listVerifyByBrief(db, brief.id)).toHaveLength(0);
  });

  it("AC-16 lets the human set any final state from any state including the same state", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "one" }]);
    const run = startRun(db, brief.id, human);
    const item = listVerifyByBrief(db, brief.id)[0];
    updateVerifyItem(db, item.id, { state: "chưa-kiểm", reason: "missing reason", lockedAt: new Date().toISOString() });

    const passed = transitionVerify(
      db,
      item.id,
      "đạt",
      { evidence: "human rerun", reason: "human checked" },
      human,
    );
    expect(passed.state).toBe("đạt");
    expect(passed.lockedAt).toBeNull();
    expect(passed.evidence).toBe("human rerun");

    const same = transitionVerify(
      db,
      item.id,
      "đạt",
      { evidence: "updated evidence", reason: "fix evidence" },
      human,
    );
    expect(same.state).toBe("đạt");
    expect(same.evidence).toBe("updated evidence");
    expect(same.reason).toBe("fix evidence");

    const failed = transitionVerify(
      db,
      item.id,
      "chưa-đạt",
      { evidence: "test failed", reason: "root cause" },
      human,
    );
    expect(failed.state).toBe("chưa-đạt");
    const inconclusive = transitionVerify(db, item.id, "chưa-kiểm", { reason: "not checked" }, human);
    expect(inconclusive.state).toBe("chưa-kiểm");
    expect(listJournalByRun(db, run.id).filter((entry) => entry.type === "verify_changed").length).toBeGreaterThan(0);
  });

  it("AC-7 lets the human set đạt with evidence only and requires reason for negative states", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "one" }]);
    const run = startRun(db, brief.id, human);
    const item = listVerifyByBrief(db, brief.id)[0];

    const missingEvidence = expectStateError(() => transitionVerify(db, item.id, "đạt", {}, human));
    expect(missingEvidence.code).toBe("evidence_required");
    expect(getVerifyItem(db, item.id)?.state).toBe("chưa-làm");

    const updated = transitionVerify(db, item.id, "đạt", { evidence: "ok" }, human);
    expect(updated.state).toBe("đạt");
    expect(updated.evidence).toBe("ok");
    const entry = listJournalByRun(db, run.id)
      .filter((journal) => journal.type === "verify_changed")
      .at(-1)!;
    expect(entry.origin).toBe("human");
    expect(JSON.parse(entry.evidence)).toMatchObject({ itemId: item.id, to: "đạt" });

    const missingReason = expectStateError(() => transitionVerify(db, item.id, "chưa-kiểm", {}, human));
    expect(missingReason.code).toBe("reason_required");
  });

  it("AC-8 edits verify definition, keeps code and rejects invalid definition changes", () => {
    const { db, brief } = draftWith([{ code: "V1", group: "agent", text: "old" }]);
    const item = listVerifyByBrief(db, brief.id)[0];

    const updated = editVerifyDefinition(db, item.id, { text: "new", group: "human" }, "clarify", human);
    expect(updated.text).toBe("new");
    expect(updated.group).toBe("human");
    expect(updated.code).toBe("V1");

    const entries = listJournalByBrief(db, brief.id).filter((entry) => entry.type === "brief_changed");
    expect(entries).toHaveLength(1);
    expect(entries[0].origin).toBe("human");
    expect(entries[0].decision).toBe("clarify");
    const evidence = JSON.parse(entries[0].evidence) as { action: string; itemId: string; fields: string[] };
    expect(evidence).toMatchObject({ action: "verify_edited", itemId: item.id });
    expect(evidence.fields).toEqual(["text", "group"]);

    const empty = expectStateError(() => editVerifyDefinition(db, item.id, { text: "   " }, "reason", human));
    expect(empty.code).toBe("verify_text_required");

    const waiting = createVerifyItem(db, {
      briefId: brief.id,
      code: "V2",
      group: "human",
      text: "wait",
      state: "chờ-human",
    });
    const invalid = expectStateError(() => editVerifyDefinition(db, waiting.id, { group: "agent" }, "move", human));
    expect(invalid.code).toBe("invalid_group_state");
    expect(getVerifyItem(db, waiting.id)?.group).toBe("human");
    expect(getVerifyItem(db, waiting.id)?.state).toBe("chờ-human");
  });

  it("AC-9 adds verify items with a reason, rejects duplicates and resets ready briefs", () => {
    const { db, brief } = draftWith();
    const added = addVerifyItem(db, brief.id, { code: "V1", group: "agent", text: "works" }, "add coverage", human);
    expect(added.code).toBe("V1");
    const journal = listJournalByBrief(db, brief.id).filter((entry) => entry.type === "brief_changed");
    expect(journal).toHaveLength(1);
    expect(JSON.parse(journal[0].evidence)).toMatchObject({
      action: "verify_added",
      itemId: added.id,
      code: "V1",
      group: "agent",
    });

    const duplicate = expectStateError(() =>
      addVerifyItem(db, brief.id, { code: "V1", group: "agent", text: "again" }, "duplicate", human),
    );
    expect(duplicate.code).toBe("verify_code_duplicate");

    const ready = setup();
    addVerifyItem(ready.db, ready.brief.id, { code: "V9", group: "human", text: "check" }, "add", human);
    const after = getBrief(ready.db, ready.brief.id)!;
    expect(after.status).toBe("draft");
    expect(after.readyAt).toBeNull();
  });

  it("AC-10 deletes verify items with a reason and resets ready briefs", () => {
    const { db, brief } = setup([
      { code: "V1", group: "agent", text: "one" },
      { code: "V2", group: "agent", text: "two" },
    ]);
    const item = listVerifyByBrief(db, brief.id)[0];

    deleteVerifyItem(db, item.id, "remove duplicate", human);

    expect(listVerifyByBrief(db, brief.id).map((entry) => entry.code)).toEqual(["V2"]);
    const after = getBrief(db, brief.id)!;
    expect(after.status).toBe("draft");
    expect(after.readyAt).toBeNull();
    const journal = listJournalByBrief(db, brief.id)
      .filter((entry) => entry.type === "brief_changed")
      .at(-1)!;
    expect(journal.origin).toBe("human");
    expect(journal.decision).toBe("remove duplicate");
    expect(JSON.parse(journal.evidence)).toMatchObject({
      action: "verify_deleted",
      itemId: item.id,
      code: "V1",
    });
  });

  it("AC-11 edits brief fields with a reason and keeps snapshot unchanged while active", () => {
    const draft = draftWith();
    const draftEdit = editBriefByHuman(draft.db, draft.brief.id, { task: "new" }, "clarify", human);
    expect(draftEdit.status).toBe("draft");
    const draftJournal = listJournalByBrief(draft.db, draft.brief.id).filter(
      (entry) => entry.type === "brief_changed",
    );
    expect(draftJournal).toHaveLength(1);
    expect(JSON.parse(draftJournal[0].evidence)).toEqual({ fields: ["task"] });

    const ready = setup();
    const readyEdit = editBriefByHuman(ready.db, ready.brief.id, { task: "new" }, "clarify", human);
    expect(readyEdit.status).toBe("draft");
    expect(readyEdit.readyAt).toBeNull();

    const active = setup();
    const run = startRun(active.db, active.brief.id, human);
    const snapshot = run.briefSnapshot;
    const activeEdit = editBriefByHuman(active.db, active.brief.id, { task: "changed" }, "new scope", human);
    expect(activeEdit.status).toBe("ready");
    expect(getRun(active.db, run.id)?.briefSnapshot).toBe(snapshot);
    const activeJournal = listJournalByRun(active.db, run.id)
      .filter((entry) => entry.type === "brief_changed")
      .at(-1)!;
    expect(activeJournal.origin).toBe("human");
    expect(activeJournal.decision).toBe("new scope");
    expect(pointerForRun(active.db, run.id)).toContain("Brief changed after gate");
  });
});
