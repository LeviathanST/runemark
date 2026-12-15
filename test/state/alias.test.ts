import { describe, expect, it } from "bun:test";
import { human, setup } from "../helpers.ts";
import { confirmProjectAlias, resolveProject } from "../../src/state/machine.ts";
import { listJournalByProject } from "../../src/store/queries.ts";

describe("project alias", () => {
  it("AC-12 and AC-14 suggest a merge without creating a project, then confirm it", () => {
    const { db, project } = setup();
    const result = resolveProject(db, { remote: "github.com/acme/renamed", rootCommit: "root-1" }, human);

    expect(result.project).toBeNull();
    expect(result.suggestion?.id).toBe(project.id);

    const suggestion = listJournalByProject(db, project.id);
    expect(suggestion.some((entry) => entry.type === "alias_suggestion" && entry.briefId === null)).toBe(true);

    const confirmed = confirmProjectAlias(db, project.id, "github.com/acme/renamed", human);
    expect(confirmed.canonicalRemote).toBe("github.com/acme/renamed");

    const events = listJournalByProject(db, project.id);
    expect(events.some((entry) => entry.type === "alias_confirmed" && entry.briefId === null)).toBe(true);

    const again = resolveProject(db, { remote: "github.com/acme/renamed", rootCommit: "root-1" }, human);
    expect(again.project?.id).toBe(project.id);
    expect(again.suggestion).toBeNull();
  });
});
