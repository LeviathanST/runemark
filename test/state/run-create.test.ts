import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import { startRun } from "../../src/state/machine.ts";
import { StateError } from "../../src/state/errors.ts";
import { createBrief, createProject } from "../../src/store/queries.ts";

describe("run creation", () => {
  it("AC-1 refuses to open a run for a draft brief", () => {
    const db = setup().db;
    const project = createProject(db, { remote: "github.com/acme/draft", rootCommit: "root-draft" });
    const draft = createBrief(db, { projectId: project.id, slug: "draft", task: "x", why: "y" });

    expect(() => startRun(db, draft.id, human)).toThrow("ready");
  });

  it("AC-2 refuses a second unwrapped run for the same brief", () => {
    const { db, brief } = setup();
    startRun(db, brief.id, human);
    expect(() => startRun(db, brief.id, human)).toThrow("unwrapped");
  });

  it("AC-5 rejects agent actor without creating a run or journal", () => {
    const { db, brief } = setup();
    let error: StateError | null = null;
    try {
      startRun(db, brief.id, agent);
    } catch (caught) {
      error = caught as StateError;
    }
    expect(error).toBeInstanceOf(StateError);
    expect(error?.code).toBe("human_only");
    expect(error?.kind).toBe("needs_user");
    expect(error?.message).toContain(`runemark open --brief ${brief.id}`);
    expect(db.query("SELECT COUNT(*) AS c FROM runs").get()).toEqual({ c: 0 });
    expect(db.query("SELECT COUNT(*) AS c FROM journal WHERE type = 'run_started'").get()).toEqual({ c: 0 });
  });
});
