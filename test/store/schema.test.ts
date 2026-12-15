import { describe, expect, it } from "bun:test";
import { openStore } from "../../src/store/db.ts";

describe("store schema", () => {
  it("AC-1 creates schema version 1 with all tables", () => {
    const db = openStore();
    const version = db.query("PRAGMA user_version").get() as { user_version: number };
    expect(version.user_version).toBe(2);

    const tables = db
      .query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all() as { name: string }[];
    const names = tables.map((row) => row.name);

    for (const table of [
      "machines",
      "projects",
      "project_aliases",
      "briefs",
      "runs",
      "run_sessions",
      "journal",
      "journal_anchors",
      "verify_items",
    ]) {
      expect(names).toContain(table);
    }
  });
});
