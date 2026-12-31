import { describe, expect, it } from "bun:test";
import { openStore } from "../../src/store/db.ts";

describe("store schema", () => {
  it("AC-1 creates schema version 8 with all tables", () => {
    const db = openStore();
    const version = db.query("PRAGMA user_version").get() as { user_version: number };
    expect(version.user_version).toBe(8);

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
      "agent_sessions",
      "journal",
      "journal_anchors",
      "verify_items",
    ]) {
      expect(names).toContain(table);
    }
    const verifyColumns = db
      .query("PRAGMA table_info(verify_items)")
      .all() as { name: string }[];
    expect(verifyColumns.map((column) => column.name)).toContain("locked_at");
    const projectColumns = db
      .query("PRAGMA table_info(projects)")
      .all() as { name: string }[];
    expect(projectColumns.map((column) => column.name)).toContain("name");
    const briefColumns = db.query("PRAGMA table_info(briefs)").all() as { name: string }[];
    expect(briefColumns.map((column) => column.name)).toContain("submitted_at");
    const sessionColumns = db.query("PRAGMA table_info(agent_sessions)").all() as { name: string }[];
    expect(sessionColumns.map((column) => column.name)).toEqual([
      "session_key",
      "session_id",
      "host_ref",
      "project_id",
      "brief_id",
      "attached_at",
      "last_seen_at",
    ]);
  });
});
