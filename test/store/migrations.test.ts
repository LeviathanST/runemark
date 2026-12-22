import { describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { migrate, migrations, type Migration } from "../../src/store/db.ts";

describe("migrations", () => {
  it("AC-8 keeps the previous version when a later migration fails", () => {
    const db = new Database(":memory:");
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
  });

  it("AC-1 backfills project names from canonical_remote on version 5", () => {
    const db = new Database(":memory:");
    migrate(db, migrations.filter((migration) => migration.version <= 4));
    const insert = db.query(
      "INSERT INTO projects (id, canonical_remote, root_commit, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    );
    insert.run("p1", "git@github.com:acme/repo.git", "root-1", "t1", "t1");
    insert.run("p2", "local:/tmp/opencode/demo", null, "t2", "t2");

    migrate(db, migrations);

    const rows = db.query("SELECT id, name, root_commit FROM projects ORDER BY id").all();
    expect(rows).toEqual([
      { id: "p1", name: "repo", root_commit: "root-1" },
      { id: "p2", name: "demo", root_commit: null },
    ]);
    const version = db.query("PRAGMA user_version").get() as { user_version: number };
    expect(version.user_version).toBe(5);
  });
});
