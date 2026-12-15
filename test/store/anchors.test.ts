import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agent, human, setup } from "../helpers.ts";
import { addAgentJournal, startRun } from "../../src/state/machine.ts";
import { listJournalByRun, staleRefsForEntry } from "../../src/store/queries.ts";

describe("journal anchors", () => {
  it("AC-10 reports changed and missing refs from the stored hash", () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-anchor-"));
    try {
      const file = join(dir, "a.txt");
      writeFileSync(file, "one");

      const { db, brief } = setup();
      const run = startRun(db, brief.id, human, { cwd: dir });
      const entry = addAgentJournal(
        db,
        {
          briefId: brief.id,
          runId: run.id,
          type: "constraint",
          refs: ["a.txt:1"],
          decision: "read the file",
          why: "the file holds the value",
        },
        agent,
      );

      expect(staleRefsForEntry(db, entry, dir)).toEqual([]);

      writeFileSync(file, "two");
      expect(staleRefsForEntry(db, entry, dir)).toEqual([{ ref: "a.txt:1", status: "changed" }]);

      rmSync(file);
      expect(staleRefsForEntry(db, entry, dir)).toEqual([{ ref: "a.txt:1", status: "missing" }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
