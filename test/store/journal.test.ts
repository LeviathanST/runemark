import { describe, expect, it } from "bun:test";
import { setup } from "../helpers.ts";
import * as queries from "../../src/store/queries.ts";

describe("journal validation", () => {
  it("AC-5 rejects entries missing required fields", () => {
    const { db, brief } = setup();
    const base = { briefId: brief.id, type: "decision" as const, origin: "agent" as const, refs: [] };

    expect(() => queries.addJournal(db, { ...base, why: "why", rejected: "B" })).toThrow(
      "decision is required",
    );
    expect(() => queries.addJournal(db, { ...base, decision: "pick A", rejected: "B" })).toThrow(
      "why is required",
    );
    expect(() => queries.addJournal(db, { ...base, decision: "pick A", why: "why" })).toThrow(
      "rejected",
    );
  });

  it("AC-6 rejects refs that are not a list of strings", () => {
    const { db, brief } = setup();
    expect(() =>
      queries.addJournal(db, {
        briefId: brief.id,
        type: "constraint",
        origin: "agent",
        refs: ["ok", 3 as never],
        decision: "note",
        why: "why",
      }),
    ).toThrow("refs must be an array of strings");
  });

  it("AC-7 exposes no journal update or delete function", () => {
    expect((queries as Record<string, unknown>).updateJournal).toBeUndefined();
    expect((queries as Record<string, unknown>).deleteJournal).toBeUndefined();
  });
});
