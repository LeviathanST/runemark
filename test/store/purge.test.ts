import { describe, expect, it } from "bun:test";
import { setup } from "../helpers.ts";
import {
  addJournal,
  attachSession,
  createBrief,
  createRun,
  createVerifyItem,
  getBrief,
  getRun,
  listJournalByBrief,
  listVerifyByBrief,
  purgeBrief,
} from "../../src/store/queries.ts";

describe("purge", () => {
  it("AC-2 removes one brief and its rows without touching another brief", () => {
    const { db, project, brief } = setup();
    const other = createBrief(db, {
      projectId: project.id,
      slug: "other",
      task: "Other task",
      why: "Other reason",
    });

    const run = createRun(db, { briefId: brief.id, attempt: 1, briefSnapshot: "{}" });
    attachSession(db, run.id, "ses_1");
    addJournal(db, {
      briefId: brief.id,
      runId: run.id,
      type: "decision",
      origin: "agent",
      refs: ["src/a.ts:1"],
      decision: "pick A",
      why: "A is cheaper",
      rejected: "B",
    });
    createVerifyItem(db, { briefId: brief.id, code: "V1", group: "agent", text: "works" });

    const otherRun = createRun(db, { briefId: other.id, attempt: 1, briefSnapshot: "{}" });
    addJournal(db, {
      briefId: other.id,
      runId: otherRun.id,
      type: "decision",
      origin: "agent",
      refs: [],
      decision: "keep",
      why: "other",
      rejected: "nothing",
    });

    purgeBrief(db, brief.id);

    expect(getBrief(db, brief.id)).toBeNull();
    expect(getRun(db, run.id)).toBeNull();
    expect(listJournalByBrief(db, brief.id)).toHaveLength(0);
    expect(listVerifyByBrief(db, brief.id)).toHaveLength(0);

    expect(getBrief(db, other.id)).not.toBeNull();
    expect(getRun(db, otherRun.id)).not.toBeNull();
    expect(listJournalByBrief(db, other.id)).toHaveLength(1);
  });
});
