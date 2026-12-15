import { describe, expect, it } from "bun:test";
import { setup } from "../helpers.ts";
import { addJournal } from "../../src/store/queries.ts";

describe("journal owner", () => {
  it("AC-9 requires exactly one of brief or project", () => {
    const { db, brief, project } = setup();

    expect(() =>
      addJournal(db, { type: "run_started", origin: "agent" }),
    ).toThrow("exactly one");

    expect(() =>
      addJournal(db, {
        briefId: brief.id,
        projectId: project.id,
        type: "run_started",
        origin: "agent",
      }),
    ).toThrow("exactly one");
  });
});
