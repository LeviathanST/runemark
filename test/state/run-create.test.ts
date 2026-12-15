import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import { startRun } from "../../src/state/machine.ts";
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
    expect(() => startRun(db, brief.id, agent)).toThrow("unwrapped");
  });
});
