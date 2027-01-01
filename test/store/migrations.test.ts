import { describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { migrate, migrations, type Migration } from "../../src/store/db.ts";

describe("migrations", () => {
  it("AC-8 keeps the previous version when a later migration fails", () => {
    const db = new Database(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    const list: Migration[] = [
      { version: 1, up: (handle) => handle.exec("CREATE TABLE first (id TEXT)") },
      {
        version: 2,
        up: (handle) => {
          handle.exec("CREATE TABLE second (id TEXT)");
          throw new Error("boom");
        },
      },
    ];

    expect(() => migrate(db, list)).toThrow("boom");

    const version = db.query("PRAGMA user_version").get() as { user_version: number };
    expect(version.user_version).toBe(1);

    const first = db.query("SELECT name FROM sqlite_master WHERE name = 'first'").get();
    const second = db.query("SELECT name FROM sqlite_master WHERE name = 'second'").get();
    expect(first).not.toBeNull();
    expect(second).toBeNull();
    expect((db.query("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys).toBe(1);
  });

  it("AC-1 backfills project names from canonical_remote on version 5", () => {
    const db = new Database(":memory:");
    migrate(db, migrations.filter((migration) => migration.version <= 4));
    const insert = db.query(
      "INSERT INTO projects (id, canonical_remote, root_commit, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    );
    insert.run("p1", "git@github.com:acme/repo.git", "root-1", "t1", "t1");
    insert.run("p2", "local:/tmp/opencode/demo", null, "t2", "t2");

    migrate(db, migrations.filter((migration) => migration.version <= 5));

    const rows = db.query("SELECT id, name, root_commit FROM projects ORDER BY id").all();
    expect(rows).toEqual([
      { id: "p1", name: "repo", root_commit: "root-1" },
      { id: "p2", name: "demo", root_commit: null },
    ]);
    const version = db.query("PRAGMA user_version").get() as { user_version: number };
    expect(version.user_version).toBe(5);
  });

  it("AC-1 migration v6 allows brief status done and preserves child rows", () => {
    const db = new Database(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    migrate(db, migrations.filter((migration) => migration.version <= 5));
    db.query(
      "INSERT INTO projects (id, canonical_remote, root_commit, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    ).run("p1", "github.com/acme/app", "root-1", "t1", "t1");
    db.query(
      `INSERT INTO briefs
        (id, project_id, slug, status, task, why, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("b1", "p1", "demo", "ready", "Task", "Why", "t1", "t1");
    db.query(
      `INSERT INTO runs
        (id, brief_id, attempt, brief_snapshot, started_at, cwd, branch, host)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("r1", "b1", 1, "{}", "t1", "", "", "");
    db.query(
      `INSERT INTO verify_items
        (id, brief_id, code, group_name, text, state, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run("v1", "b1", "V1", "agent", "check", "chưa-làm", "t1");
    db.query(
      `INSERT INTO journal
        (id, brief_id, type, origin, refs, decision, why, rejected, evidence, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("j1", "b1", "run_started", "human", "[]", "start", "", "", "", "t1");

    migrate(db, migrations);

    const version = db.query("PRAGMA user_version").get() as { user_version: number };
    expect(version.user_version).toBe(10);
    expect(db.query("SELECT COUNT(*) AS count FROM pragma_table_info('journal_anchors') WHERE name IN ('excerpt', 'excerpt_line')").get()).toEqual({ count: 2 });
    for (const table of ["comment_sessions", "brief_comments", "comment_mentions", "comment_session_events"]) {
      expect(
        db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table),
      ).not.toBeNull();
    }
    expect(db.query("SELECT id, status FROM briefs WHERE id = 'b1'").get()).toEqual({
      id: "b1",
      status: "ready",
    });
    expect(db.query("SELECT COUNT(*) AS count FROM runs WHERE brief_id = 'b1'").get()).toEqual({ count: 1 });
    expect(db.query("SELECT COUNT(*) AS count FROM verify_items WHERE brief_id = 'b1'").get()).toEqual({ count: 1 });
    expect(db.query("SELECT COUNT(*) AS count FROM journal WHERE brief_id = 'b1'").get()).toEqual({ count: 1 });

    db.query("UPDATE briefs SET status = 'done' WHERE id = 'b1'").run();
    expect(db.query("SELECT status FROM briefs WHERE id = 'b1'").get()).toEqual({ status: "done" });
  });

  it("AC-1 migration v10 adds quote_source empty for existing comments", () => {
    const db = new Database(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    migrate(db, migrations.filter((migration) => migration.version <= 8));
    db.query(
      "INSERT INTO projects (id, canonical_remote, root_commit, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    ).run("p1", "github.com/acme/app", "root-1", "t1", "t1");
    db.query(
      `INSERT INTO briefs
        (id, project_id, slug, status, task, why, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("b1", "p1", "demo", "ready", "Task", "Why", "t1", "t1");
    db.query(
      `INSERT INTO comment_sessions (id, brief_id, field, title, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run("s1", "b1", "task", "Session", "open", "t1", "t1");
    db.query(
      `INSERT INTO brief_comments (id, session_id, quote, body, origin, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run("c1", "s1", "old quote", "body", "human", "t1");

    migrate(db, migrations);

    const version = db.query("PRAGMA user_version").get() as { user_version: number };
    expect(version.user_version).toBe(10);
    expect(db.query("SELECT quote, quote_source FROM brief_comments WHERE id = 'c1'").get()).toEqual({
      quote: "old quote",
      quote_source: "",
    });
  });
});
