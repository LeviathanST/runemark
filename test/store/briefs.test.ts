import { describe, expect, it } from "bun:test";
import { setup } from "../helpers.ts";
import { createBrief, createProject } from "../../src/store/queries.ts";

describe("brief uniqueness", () => {
  it("AC-3 rejects a duplicate slug in one project and allows it in another", () => {
    const { db, project } = setup();
    expect(() =>
      createBrief(db, { projectId: project.id, slug: "demo", task: "again", why: "again" }),
    ).toThrow();

    const other = createProject(db, { remote: "github.com/acme/other", rootCommit: "root-2" });
    expect(() =>
      createBrief(db, { projectId: other.id, slug: "demo", task: "ok", why: "ok" }),
    ).not.toThrow();
  });
});
