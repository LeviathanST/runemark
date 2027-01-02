import { describe, expect, it } from "bun:test";
import { setup } from "../helpers.ts";
import {
  addCommentMention,
  countOpenSessionsByBrief,
  createBrief,
  createBriefCommentRow,
  createCommentSession,
  createCommentSessionEvent,
  getBriefComment,
  getCommentSession,
  listCommentMentions,
  listCommentSessionEvents,
  listCommentSessionsByBrief,
  listCommentsBySession,
  purgeBrief,
  updateCommentSessionStatus,
} from "../../src/store/queries.ts";

describe("comment session store", () => {
  it("AC-1 stores sessions, flat comments, mentions and events", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "works" }]);
    const item = db.query("SELECT id FROM verify_items WHERE brief_id = ?").get(brief.id) as { id: string };

    const fieldSession = createCommentSession(db, {
      briefId: brief.id,
      field: "task",
      title: "Task wording",
    });
    const verifySession = createCommentSession(db, {
      briefId: brief.id,
      verifyItemId: item.id,
      title: "Verify evidence",
    });
    const first = createBriefCommentRow(db, {
      sessionId: fieldSession.id,
      quote: "thing",
      quoteSource: { kind: "field", field: "task" },
      body: "Tighten this",
      origin: "human",
    });
    const second = createBriefCommentRow(db, {
      sessionId: fieldSession.id,
      body: "Done",
      origin: "agent",
    });
    addCommentMention(db, second.id, { kind: "comment", id: first.id });
    addCommentMention(db, second.id, { kind: "session", id: verifySession.id });
    const created = createCommentSessionEvent(db, {
      sessionId: fieldSession.id,
      type: "created",
      origin: "human",
    });
    const closed = createCommentSessionEvent(db, {
      sessionId: fieldSession.id,
      type: "closed",
      origin: "human",
    });
    updateCommentSessionStatus(db, fieldSession.id, "closed");

    expect(getCommentSession(db, fieldSession.id)?.status).toBe("closed");
    expect(listCommentSessionsByBrief(db, brief.id).map((session) => session.id)).toEqual([
      verifySession.id,
      fieldSession.id,
    ]);
    expect(listCommentsBySession(db, fieldSession.id).map((comment) => comment.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(getBriefComment(db, first.id)?.quoteSource).toEqual({ kind: "field", field: "task" });
    expect(getBriefComment(db, second.id)?.quoteSource).toBeNull();
    expect(getBriefComment(db, second.id)?.mentions).toEqual([
      { kind: "comment", id: first.id },
      { kind: "session", id: verifySession.id },
    ]);
    expect(listCommentMentions(db, second.id).length).toBe(2);
    expect(listCommentSessionEvents(db, fieldSession.id).map((event) => event.id)).toEqual([
      created.id,
      closed.id,
    ]);
    expect(countOpenSessionsByBrief(db).get(brief.id)).toBe(1);
  });

  it("AC-1 enforces session target and mention constraints in schema", () => {
    const { db, brief } = setup();
    const insertSession = db.query(
      `INSERT INTO comment_sessions (id, brief_id, field, verify_item_id, title, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'x', 'open', 't', 't')`,
    );
    expect(() => insertSession.run("s0", brief.id, null, null)).toThrow();

    const session = createCommentSession(db, { briefId: brief.id, field: "task", title: "A" });
    const comment = createBriefCommentRow(db, { sessionId: session.id, body: "b", origin: "human" });
    const insertMention = db.query(
      `INSERT INTO comment_mentions (id, comment_id, target_comment_id, target_session_id)
       VALUES (?, ?, ?, ?)`,
    );
    expect(() => insertMention.run("m0", comment.id, null, null)).toThrow();
  });

  it("AC-1 purge brief removes sessions, comments, mentions and events without touching another brief", () => {
    const { db, brief, project } = setup();
    const other = createBrief(db, { projectId: project.id, slug: "other", task: "Other", why: "Other" });
    const session = createCommentSession(db, { briefId: brief.id, field: "task", title: "Removed" });
    const otherSession = createCommentSession(db, { briefId: other.id, field: "task", title: "Kept" });
    const comment = createBriefCommentRow(db, { sessionId: session.id, body: "x", origin: "human" });
    const keptComment = createBriefCommentRow(db, { sessionId: otherSession.id, body: "y", origin: "human" });
    addCommentMention(db, comment.id, { kind: "session", id: otherSession.id });
    addCommentMention(db, keptComment.id, { kind: "session", id: session.id });
    createCommentSessionEvent(db, { sessionId: session.id, type: "created", origin: "human" });

    purgeBrief(db, brief.id);

    expect(getCommentSession(db, session.id)).toBeNull();
    expect(getBriefComment(db, comment.id)).toBeNull();
    expect(listCommentsBySession(db, session.id)).toEqual([]);
    expect(listCommentSessionEvents(db, session.id)).toEqual([]);
    expect(getCommentSession(db, otherSession.id)).not.toBeNull();
    expect(listCommentMentions(db, keptComment.id)).toEqual([]);
  });
});
