import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import {
  abandonRun,
  addVerifyItem,
  deleteVerifyItem,
  dropBrief,
  editBriefByHuman,
  editVerifyDefinition,
  markBriefDone,
  startRun,
  updateBrief,
  wrapRun,
} from "../../src/state/machine.ts";
import { StateError } from "../../src/state/errors.ts";
import {
  getBrief,
  listJournalByBrief,
  listRunsByBrief,
  listVerifyByBrief,
  updateVerifyItem,
} from "../../src/store/queries.ts";

function expectStateError(fn: () => unknown): StateError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(StateError);
    return error as StateError;
  }
  throw new Error("expected StateError");
}

describe("brief done", () => {
  it("AC-15 requires a ready brief with at least one wrapped run", () => {
    const { db, brief } = setup();
    expect(expectStateError(() => markBriefDone(db, brief.id, human)).code).toBe("brief_runs_not_wrapped");

    const run = startRun(db, brief.id, human);
    expect(expectStateError(() => markBriefDone(db, brief.id, human)).code).toBe("brief_runs_not_wrapped");

    wrapRun(db, run.id, human, { declareEmpty: true });
    const done = markBriefDone(db, brief.id, human);
    expect(done.status).toBe("done");
    const journal = listJournalByBrief(db, brief.id)
      .filter((entry) => entry.type === "brief_changed")
      .at(-1)!;
    expect(journal.origin).toBe("human");
    expect(journal.decision).toBe("brief marked done");

    expect(expectStateError(() => markBriefDone(db, brief.id, agent)).code).toBe("human_only");
  });

  it("AC-15 rejects abandoned or mixed runs", () => {
    const { db, brief } = setup();
    const first = startRun(db, brief.id, human);
    abandonRun(db, first.id, "first attempt failed", human);
    expect(expectStateError(() => markBriefDone(db, brief.id, human)).code).toBe("brief_runs_not_wrapped");

    const second = startRun(db, brief.id, human);
    wrapRun(db, second.id, human, { declareEmpty: true });
    expect(listRunsByBrief(db, brief.id).map((run) => run.outcome)).toEqual(["wrapped", "abandoned"]);
    expect(expectStateError(() => markBriefDone(db, brief.id, human)).code).toBe("brief_runs_not_wrapped");
  });

  it("AC-15 keeps a done brief read-only and rejects drop or new runs", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "works" }]);
    const item = listVerifyByBrief(db, brief.id)[0];
    updateVerifyItem(db, item.id, { state: "đạt", evidence: "test green" });
    const run = startRun(db, brief.id, human);
    wrapRun(db, run.id, human, { declareEmpty: true });
    const done = markBriefDone(db, brief.id, human);
    expect(done.status).toBe("done");

    expect(expectStateError(() => updateBrief(db, brief.id, { task: "x" }, human)).code).toBe("brief_done");
    expect(expectStateError(() => editBriefByHuman(db, brief.id, { task: "x" }, "reason", human)).code).toBe(
      "brief_done",
    );
    expect(
      expectStateError(() =>
        addVerifyItem(db, brief.id, { code: "V2", group: "agent", text: "more" }, "reason", human),
      ).code,
    ).toBe("brief_done");
    expect(
      expectStateError(() => editVerifyDefinition(db, item.id, { text: "x" }, "reason", human)).code,
    ).toBe("brief_done");
    expect(expectStateError(() => deleteVerifyItem(db, item.id, "reason", human)).code).toBe("brief_done");
    expect(expectStateError(() => dropBrief(db, brief.id, human)).code).toBe("brief_done");
    expect(expectStateError(() => startRun(db, brief.id, human)).code).toBe("brief_not_ready");
    expect(getBrief(db, brief.id)?.status).toBe("done");
  });
});
