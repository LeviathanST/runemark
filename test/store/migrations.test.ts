import { describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { migrate, type Migration } from "../../src/store/db.ts";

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
});
