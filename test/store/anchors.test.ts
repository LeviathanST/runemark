import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agent, human, setup } from "../helpers.ts";
import { addAgentJournal, startRun } from "../../src/state/machine.ts";
import { listJournalByRun, readRefView, staleRefsForEntry } from "../../src/store/queries.ts";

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

  it("AC-30 captures an excerpt for path:line refs and reads path refs live", () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-refview-"));
    try {
      const lines = ["l1", "l2", "l3", "l4", "l5", "l6", "l7", "l8", "l9", "l10"];
      writeFileSync(join(dir, "notes.txt"), lines.join("\n"));

      const { db, brief } = setup();
      const run = startRun(db, brief.id, human, { cwd: dir });
      const entry = addAgentJournal(
        db,
        {
          briefId: brief.id,
          runId: run.id,
          type: "decision",
          refs: ["notes.txt:5", "notes.txt", "D28", "https://example.com/x"],
          decision: "point at notes",
          why: "notes explain the choice",
          rejected: "symbol only",
        },
        agent,
      );

      const lineView = readRefView(db, entry.id, "notes.txt:5", dir);
      expect(lineView.kind).toBe("line");
      if (lineView.kind === "line") {
        expect(lineView.content).toBe("l5");
        expect(lineView.line).toBe(5);
      }

      // sửa file sau khi ghi: excerpt dòng giữ nguyên, path ref đọc nội dung mới
      writeFileSync(join(dir, "notes.txt"), lines.map((l) => l + "!" ).join("\n"));
      const lineAgain = readRefView(db, entry.id, "notes.txt:5", dir);
      expect(lineAgain.kind).toBe("line");
      if (lineAgain.kind === "line") expect(lineAgain.content).toBe("l5");

      const fileView = readRefView(db, entry.id, "notes.txt", dir);
      expect(fileView.kind).toBe("file");
      if (fileView.kind === "file") expect(fileView.content).toContain("l5!");

      expect(readRefView(db, entry.id, "D28", dir).kind).toBe("none");
      expect(readRefView(db, entry.id, "https://example.com/x", dir).kind).toBe("none");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
