import { describe, expect, it } from "bun:test";
import { setup } from "../helpers.ts";
import {
  countOpenCommentsByBrief,
  createBrief,
  createBriefComment,
  createVerifyItem,
  getBriefComment,
  listCommentsByBrief,
  purgeBrief,
  resolveBriefCommentRow,
} from "../../src/store/queries.ts";

describe("brief comments store", () => {
  it("AC-1 stores top-level comments and replies and counts open top-level comments", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "works" }]);
    const item = db.query("SELECT id FROM verify_items WHERE brief_id = ?").get(brief.id) as { id: string };

    const top = createBriefComment(db, {
      briefId: brief.id,
      field: "task",
      quote: "thing",
      body: "Tighten this",
      origin: "human",
    });
    const reply = createBriefComment(db, {
      briefId: brief.id,
      parentId: top.id,
      body: "Updated the task",
      origin: "agent",
    });
    const onVerify = createBriefComment(db, {
      briefId: brief.id,
      verifyItemId: item.id,
      body: "Add evidence",
      origin: "human",
    });

    expect(getBriefComment(db, top.id)?.body).toBe("Tighten this");
    expect(listCommentsByBrief(db, brief.id).map((comment) => comment.id)).toEqual([
      top.id,
      reply.id,
      onVerify.id,
    ]);
    expect(countOpenCommentsByBrief(db).get(brief.id)).toBe(2);

    resolveBriefCommentRow(db, top.id, "2026-12-29T00:00:00.000Z");
    expect(getBriefComment(db, top.id)?.resolvedAt).toBe("2026-12-29T00:00:00.000Z");
    expect(countOpenCommentsByBrief(db).get(brief.id)).toBe(1);
  });

  it("AC-1 rejects a top-level comment with zero or two targets and a reply with a target", () => {
    const { db, brief } = setup();
    const item = db.query("SELECT id FROM verify_items WHERE brief_id = ?").get(brief.id);
    expect(item).toBeNull();
    const verify = createVerifyItem(db, { briefId: brief.id, code: "V1", group: "agent", text: "works" });
    const top = createBriefComment(db, {
      briefId: brief.id,
      field: "task",
      body: "valid top",
      origin: "human",
    });
    const insert = db.query(
      `INSERT INTO brief_comments (id, brief_id, parent_id, field, verify_item_id, quote, body, origin, created_at)
       VALUES (?, ?, ?, ?, ?, '', 'x', 'human', 't')`,
    );

    expect(() => insert.run("c0", brief.id, null, null, null)).toThrow();
    expect(() => insert.run("c1", brief.id, null, "task", verify.id)).toThrow();
    expect(() => insert.run("c2", brief.id, top.id, "task", null)).toThrow();
    expect(() => insert.run("c3", brief.id, top.id, null, verify.id)).toThrow();
  });

  it("AC-1 purge brief removes its comments without touching another brief", () => {
    const { db, brief, project } = setup();
    const other = createBrief(db, { projectId: project.id, slug: "other", task: "Other", why: "Other" });
    const keep = createBriefComment(db, {
      briefId: brief.id,
      field: "task",
      body: "Removed with brief",
      origin: "human",
    });
    const kept = createBriefComment(db, {
      briefId: other.id,
      field: "task",
      body: "Kept",
      origin: "human",
    });

    purgeBrief(db, brief.id);

    expect(getBriefComment(db, keep.id)).toBeNull();
    expect(getBriefComment(db, kept.id)).not.toBeNull();
  });
});
