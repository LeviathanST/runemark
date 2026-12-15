import { describe, expect, it } from "bun:test";
import { setup } from "../helpers.ts";
import { createRun } from "../../src/store/queries.ts";

describe("run attempts", () => {
  it("AC-4 rejects the same attempt twice for one brief", () => {
    const { db, brief } = setup();
    createRun(db, { briefId: brief.id, attempt: 1, briefSnapshot: "{}" });
    expect(() => createRun(db, { briefId: brief.id, attempt: 1, briefSnapshot: "{}" })).toThrow();
    expect(() => createRun(db, { briefId: brief.id, attempt: 2, briefSnapshot: "{}" })).not.toThrow();
  });
});
