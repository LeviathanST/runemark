import { describe, expect, it } from "bun:test";
import { openStore } from "../../src/store/db.ts";

describe("store schema", () => {
  it("AC-1 creates schema version 10 with all tables", () => {
    const db = openStore();
    const version = db.query("PRAGMA user_version").get() as { user_version: number };
    expect(version.user_version).toBe(10);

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
      "comment_sessions",
      "brief_comments",
      "comment_mentions",
      "comment_session_events",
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
    const anchorColumns = db
      .query("PRAGMA table_info(journal_anchors)")
      .all() as { name: string }[];
    expect(anchorColumns.map((column) => column.name)).toEqual(
      expect.arrayContaining(["excerpt", "excerpt_line"]),
    );
    const briefColumns = db.query("PRAGMA table_info(briefs)").all() as { name: string }[];
    expect(briefColumns.map((column) => column.name)).toContain("submitted_at");
    const agentColumns = db.query("PRAGMA table_info(agent_sessions)").all() as { name: string }[];
    expect(agentColumns.map((column) => column.name)).toEqual([
      "session_key",
      "session_id",
      "host_ref",
      "project_id",
      "brief_id",
      "attached_at",
      "last_seen_at",
    ]);
    const commentSessionColumns = db
      .query("PRAGMA table_info(comment_sessions)")
      .all() as { name: string }[];
    expect(commentSessionColumns.map((column) => column.name)).toEqual(
      expect.arrayContaining(["field", "verify_item_id", "title", "status", "created_at", "updated_at"]),
    );
    const commentColumns = db
      .query("PRAGMA table_info(brief_comments)")
      .all() as { name: string }[];
    expect(commentColumns.map((column) => column.name)).toEqual(
      expect.arrayContaining(["session_id", "quote", "quote_source", "body", "origin", "created_at"]),
    );
    expect(commentColumns.map((column) => column.name)).not.toContain("parent_id");
    expect(commentColumns.map((column) => column.name)).not.toContain("resolved_at");
  });
});
