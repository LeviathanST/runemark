import { describe, expect, it } from "bun:test";
import { openStore } from "../../src/store/db.ts";
import { defaultProjectName } from "../../src/store/project-name.ts";
import { createProject, listProjects } from "../../src/store/queries.ts";

describe("project name", () => {
  it("AC-2 derives default names, keeps explicit names and allows duplicates", () => {
    expect(defaultProjectName("github.com/acme/app")).toBe("app");
    expect(defaultProjectName("git@github.com:acme/app.git")).toBe("app");
    expect(defaultProjectName("https://example.com/acme/app.git/")).toBe("app");
    expect(defaultProjectName("local:/tmp/opencode/runemark-demo")).toBe("runemark-demo");

    const db = openStore();
    const first = createProject(db, { remote: "github.com/acme/app", rootCommit: "root-1" });
    expect(first.name).toBe("app");

    const second = createProject(db, { remote: "local:/tmp/opencode/other", name: " Demo " });
    expect(second.name).toBe("Demo");

    const third = createProject(db, { remote: "local:/tmp/opencode/app" });
    expect(third.name).toBe("app");
    expect(listProjects(db).filter((project) => project.name === "app")).toHaveLength(2);
  });
});
