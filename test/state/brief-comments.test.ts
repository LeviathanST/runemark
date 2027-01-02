import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import {
  addCommentSessionComment,
  closeCommentSession,
  createCommentSession,
  dropBrief,
  listCommentSessions,
  markBriefDone,
  reopenCommentSession,
  startRun,
  wrapRun,
} from "../../src/state/machine.ts";
import { StateError } from "../../src/state/errors.ts";
import { callTool, tools } from "../../src/mcp/tools.ts";
import { TOOL_NAMES } from "../../src/mcp/tool-names.ts";
import {
  createBrief,
  createVerifyItem,
  updateBriefFields,
  updateVerifyItem,
} from "../../src/store/queries.ts";

function expectStateError(fn: () => unknown): StateError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(StateError);
    return error as StateError;
  }
  throw new Error("expected StateError");
}

function briefScope(projectId: string, briefId: string) {
  return { projectId, briefId, runId: null, phase: "briefing" as const, source: "env" as const };
}

describe("comment sessions", () => {
  it("AC-2 creates sessions and flat comments, allows human close/reopen only, and records timeline events", () => {
    const { db, brief, project } = setup();
    const draft = createBrief(db, { projectId: project.id, slug: "draft", task: "Draft task", why: "Draft why" });

    const humanSession = createCommentSession(
      db,
      draft.id,
      { field: "task", title: "Clarify task", body: "Human note", quote: "task" },
      human,
    );
    expect(humanSession.status).toBe("open");
    expect(humanSession.comments.length).toBe(1);
    expect(humanSession.comments[0].origin).toBe("human");
    expect(humanSession.events.map((event) => event.type)).toEqual(["created"]);
    expect(humanSession.events[0].origin).toBe("human");

    const agentSession = createCommentSession(
      db,
      brief.id,
      { field: "why", title: "Question why", body: "Agent question" },
      agent,
    );
    expect(agentSession.comments[0].origin).toBe("agent");
    expect(agentSession.events[0].origin).toBe("agent");

    const added = addCommentSessionComment(db, agentSession.id, { body: "Agent follow-up", quote: "reason" }, agent);
    expect(added.origin).toBe("agent");
    expect(added.sessionId).toBe(agentSession.id);
    const secondHuman = addCommentSessionComment(db, humanSession.id, { body: "Human follow-up" }, human);
    expect(secondHuman.origin).toBe("human");

    const closed = closeCommentSession(db, humanSession.id, human);
    expect(closed.status).toBe("closed");
    expect(closed.events.map((event) => event.type)).toEqual(["created", "closed"]);
    expect(closed.events[1].origin).toBe("human");
    const closedAgain = closeCommentSession(db, humanSession.id, human);
    expect(closedAgain.events.length).toBe(2);

    const closedComment = expectStateError(() =>
      addCommentSessionComment(db, closed.id, { body: "late" }, human),
    );
    expect(closedComment.code).toBe("session_closed");
    expect(closedComment.kind).toBe("needs_user");

    const reopened = reopenCommentSession(db, humanSession.id, human);
    expect(reopened.status).toBe("open");
    expect(reopened.events.map((event) => event.type)).toEqual(["created", "closed", "reopened"]);
    const reopenedAgain = reopenCommentSession(db, humanSession.id, human);
    expect(reopenedAgain.events.length).toBe(3);

    const agentClose = expectStateError(() => closeCommentSession(db, agentSession.id, agent));
    expect(agentClose.code).toBe("human_only");
    const agentReopen = expectStateError(() => reopenCommentSession(db, agentSession.id, agent));
    expect(agentReopen.code).toBe("human_only");

    const noTitle = expectStateError(() =>
      createCommentSession(db, draft.id, { field: "task", body: "x" }, human),
    );
    expect(noTitle.code).toBe("comment_title_required");
    const noBody = expectStateError(() =>
      createCommentSession(db, draft.id, { field: "task", title: "x", body: "  " }, human),
    );
    expect(noBody.code).toBe("comment_body_required");
    const noCommentBody = expectStateError(() =>
      addCommentSessionComment(db, humanSession.id, { body: " " }, human),
    );
    expect(noCommentBody.code).toBe("comment_body_required");

    const dropped = createBrief(db, { projectId: project.id, slug: "dropped", task: "T", why: "W" });
    const droppedSession = createCommentSession(db, dropped.id, { field: "task", title: "D", body: "x" }, human);
    dropBrief(db, dropped.id, human);
    expect(expectStateError(() => createCommentSession(db, dropped.id, { field: "task", title: "D2", body: "x" }, human)).code).toBe("brief_dropped");
    expect(expectStateError(() => addCommentSessionComment(db, droppedSession.id, { body: "x" }, human)).code).toBe("brief_dropped");
    expect(expectStateError(() => closeCommentSession(db, droppedSession.id, human)).code).toBe("brief_dropped");
    expect(expectStateError(() => reopenCommentSession(db, droppedSession.id, human)).code).toBe("brief_dropped");

    const doneSession = createCommentSession(db, brief.id, { field: "task", title: "Done", body: "x" }, human);
    const run = startRun(db, brief.id, human);
    wrapRun(db, run.id, human, { declareEmpty: true });
    markBriefDone(db, brief.id, human);
    expect(expectStateError(() => createCommentSession(db, brief.id, { field: "task", title: "D2", body: "x" }, human)).code).toBe("brief_done");
    expect(expectStateError(() => addCommentSessionComment(db, doneSession.id, { body: "x" }, human)).code).toBe("brief_done");
    expect(expectStateError(() => closeCommentSession(db, doneSession.id, human)).code).toBe("brief_done");
    expect(expectStateError(() => reopenCommentSession(db, doneSession.id, human)).code).toBe("brief_done");
  });

  it("AC-3 rejects invalid targets and mentions, dedupes mentions and computes quoteStale", () => {
    const { db, brief, project } = setup([
      { code: "V1", group: "agent", text: "works" },
      { code: "V2", group: "agent", text: "other" },
    ]);
    const other = createBrief(db, { projectId: project.id, slug: "other", task: "Other", why: "Other" });
    const foreignItem = createVerifyItem(db, { briefId: other.id, code: "V9", group: "agent", text: "elsewhere" });
    const item = db.query("SELECT id FROM verify_items WHERE brief_id = ? ORDER BY code LIMIT 1").get(brief.id) as {
      id: string;
    };

    const noTarget = expectStateError(() =>
      createCommentSession(db, brief.id, { title: "x", body: "x" }, human),
    );
    expect(noTarget.code).toBe("comment_target_invalid");
    const bothTargets = expectStateError(() =>
      createCommentSession(db, brief.id, { field: "task", itemId: item.id, title: "x", body: "x" }, human),
    );
    expect(bothTargets.code).toBe("comment_target_invalid");
    const badField = expectStateError(() =>
      createCommentSession(db, brief.id, { field: "slug", title: "x", body: "x" }, human),
    );
    expect(badField.code).toBe("comment_target_invalid");
    const foreign = expectStateError(() =>
      createCommentSession(db, brief.id, { itemId: foreignItem.id, title: "x", body: "x" }, human),
    );
    expect(foreign.code).toBe("comment_target_invalid");

    const first = createCommentSession(
      db,
      brief.id,
      { field: "task", title: "First", body: "first body", quote: "thing" },
      human,
    );
    const second = createCommentSession(
      db,
      brief.id,
      { field: "why", title: "Second", body: "second body" },
      human,
    );
    const otherSession = createCommentSession(
      db,
      other.id,
      { field: "task", title: "Other", body: "other body" },
      human,
    );

    const firstComment = first.comments[0];
    const secondComment = second.comments[0];

    const createWithCommentMention = expectStateError(() =>
      createCommentSession(
        db,
        brief.id,
        { field: "context", title: "Third", body: "x", mentions: [{ kind: "comment", id: firstComment.id }] },
        human,
      ),
    );
    expect(createWithCommentMention.code).toBe("comment_mention_invalid");

    const withMention = createCommentSession(
      db,
      brief.id,
      { field: "context", title: "Third", body: "third body", mentions: [{ kind: "session", id: second.id }] },
      human,
    );
    expect(withMention.comments[0].mentions).toEqual([{ kind: "session", id: second.id }]);

    const mentioned = addCommentSessionComment(
      db,
      first.id,
      {
        body: "mentions",
        mentions: [
          { kind: "comment", id: firstComment.id },
          { kind: "session", id: second.id },
          { kind: "session", id: second.id },
        ],
      },
      agent,
    );
    expect(mentioned.mentions).toEqual([
      { kind: "comment", id: firstComment.id },
      { kind: "session", id: second.id },
    ]);

    const badCommentMention = expectStateError(() =>
      addCommentSessionComment(
        db,
        first.id,
        { body: "x", mentions: [{ kind: "comment", id: secondComment.id }] },
        human,
      ),
    );
    expect(badCommentMention.code).toBe("comment_mention_invalid");
    const selfSessionMention = expectStateError(() =>
      addCommentSessionComment(db, first.id, { body: "x", mentions: [{ kind: "session", id: first.id }] }, human),
    );
    expect(selfSessionMention.code).toBe("comment_mention_invalid");
    const foreignSessionMention = expectStateError(() =>
      addCommentSessionComment(
        db,
        first.id,
        { body: "x", mentions: [{ kind: "session", id: otherSession.id }] },
        human,
      ),
    );
    expect(foreignSessionMention.code).toBe("comment_mention_invalid");
    const badShape = expectStateError(() =>
      addCommentSessionComment(db, first.id, { body: "x", mentions: [{ kind: "user", id: "u1" }] }, human),
    );
    expect(badShape.code).toBe("comment_mention_invalid");

    const listed = listCommentSessions(db, brief.id, "all");
    const firstView = listed.find((session) => session.id === first.id)!;
    expect(firstView.comments[0].quoteStale).toBe(false);
    updateBriefFields(db, brief.id, { task: "Another task" });
    expect(listCommentSessions(db, brief.id, "all").find((session) => session.id === first.id)!.comments[0].quoteStale).toBe(true);
    expect(listCommentSessions(db, brief.id, "all").find((s) => s.id === second.id)!.comments[0].quoteStale).toBe(false);

    const verifySession = createCommentSession(
      db,
      brief.id,
      { itemId: item.id, title: "Verify quote", body: "check", quote: "works" },
      agent,
    );
    expect(listCommentSessions(db, brief.id, "all").find((s) => s.id === verifySession.id)!.comments[0].quoteStale).toBe(false);
    updateVerifyItem(db, item.id, { text: "changed text" });
    expect(listCommentSessions(db, brief.id, "all").find((s) => s.id === verifySession.id)!.comments[0].quoteStale).toBe(true);
  });

  it("AC-8 stores quote source from the session target and keeps legacy quotes sourceless", () => {
    const { db, brief } = setup([{ code: "V1", group: "agent", text: "works here" }]);
    const item = db.query("SELECT id FROM verify_items WHERE brief_id = ?").get(brief.id) as { id: string };

    const fieldSession = createCommentSession(
      db,
      brief.id,
      { field: "task", title: "Field quote", body: "body", quote: "Task" },
      human,
    );
    expect(fieldSession.comments[0].quoteSource).toEqual({ kind: "field", field: "task" });

    const itemSession = createCommentSession(
      db,
      brief.id,
      { itemId: item.id, title: "Item quote", body: "body", quote: "works" },
      agent,
    );
    expect(itemSession.comments[0].quoteSource).toEqual({ kind: "item", itemId: item.id, code: "V1" });

    const added = addCommentSessionComment(db, itemSession.id, { body: "reply", quote: "here" }, human);
    expect(added.quoteSource).toEqual({ kind: "item", itemId: item.id, code: "V1" });

    const noQuote = addCommentSessionComment(db, itemSession.id, { body: "no quote" }, agent);
    expect(noQuote.quote).toBe("");
    expect(noQuote.quoteSource).toBeNull();

    db.query("UPDATE brief_comments SET quote_source = '' WHERE id = ?").run(added.id);
    const legacy = listCommentSessions(db, brief.id, "all")
      .find((session) => session.id === itemSession.id)!
      .comments.find((comment) => comment.id === added.id)!;
    expect(legacy.quote).toBe("here");
    expect(legacy.quoteSource).toBeNull();

    const listed = callTool(db, agent, "brief_comment_list", { briefId: brief.id, status: "all" }, briefScope(brief.projectId, brief.id)) as {
      id: string;
      comments: { id: string; quoteSource: unknown }[];
    }[];
    const listedField = listed.find((session) => session.id === fieldSession.id)!;
    expect(listedField.comments[0].quoteSource).toEqual({ kind: "field", field: "task" });
  });

  it("AC-4 exposes three comment session tools and no close/reopen MCP tools", () => {
    const { db, brief } = setup();
    expect(TOOL_NAMES.length).toBe(14);
    expect(TOOL_NAMES).toContain("brief_comment_list");
    expect(TOOL_NAMES).toContain("brief_comment_create");
    expect(TOOL_NAMES).toContain("brief_comment_add");
    expect(TOOL_NAMES).not.toContain("brief_comment_reply");
    expect(tools.some((tool) => /close|reopen/.test(tool.name))).toBe(false);

    const created = callTool(
      db,
      agent,
      "brief_comment_create",
      { briefId: brief.id, field: "task", title: "Agent topic", body: "Agent question" },
      briefScope(brief.projectId, brief.id),
    ) as { session: { id: string; comments: { id: string; origin: string }[]; events: { type: string }[] }; comment: { id: string } };
    expect(created.session.comments[0].origin).toBe("agent");
    expect(created.session.events[0].type).toBe("created");

    const added = callTool(db, agent, "brief_comment_add", {
      sessionId: created.session.id,
      body: "Agent follow up",
    }, briefScope(brief.projectId, brief.id)) as { id: string; origin: string };
    expect(added.origin).toBe("agent");

    const listed = callTool(db, agent, "brief_comment_list", { briefId: brief.id, status: "all" }, briefScope(brief.projectId, brief.id)) as {
      id: string;
      comments: { id: string }[];
      events: { type: string }[];
    }[];
    expect(listed.length).toBe(1);
    expect(listed[0].id).toBe(created.session.id);
    expect(listed[0].comments.length).toBe(2);
    expect(listed[0].events.length).toBe(1);
  });

  it("AC-7 filters sessions by unread, read and all", () => {
    const { db, brief } = setup();
    const binding = briefScope(brief.projectId, brief.id);
    const list = (args: Record<string, unknown> = {}) =>
      callTool(db, agent, "brief_comment_list", { briefId: brief.id, ...args }, binding) as {
        id: string;
        status: string;
        comments: { id: string; origin: string }[];
      }[];

    const humanSession = createCommentSession(
      db,
      brief.id,
      { field: "task", title: "Human topic", body: "Human asks" },
      human,
    );
    expect(list().map((session) => session.id)).toEqual([humanSession.id]);
    expect(list({ status: "read" })).toEqual([]);
    expect(list({ status: "all" }).length).toBe(1);

    callTool(db, agent, "brief_comment_add", { sessionId: humanSession.id, body: "Agent answer" }, binding);
    expect(list()).toEqual([]);
    expect(list({ status: "read" }).map((session) => session.id)).toEqual([humanSession.id]);

    addCommentSessionComment(db, humanSession.id, { body: "Human follow up" }, human);
    expect(list().map((session) => session.id)).toEqual([humanSession.id]);
    expect(list({ status: "read" })).toEqual([]);

    callTool(db, agent, "brief_comment_add", { sessionId: humanSession.id, body: "Agent second answer" }, binding);
    expect(list()).toEqual([]);

    const second = createCommentSession(
      db,
      brief.id,
      { field: "why", title: "Second topic", body: "Need close" },
      human,
    );
    expect(list().map((session) => session.id)).toEqual([second.id]);
    closeCommentSession(db, second.id, human);
    expect(list()).toEqual([]);
    expect(list({ status: "read" }).map((session) => session.id).sort()).toEqual(
      [humanSession.id, second.id].sort(),
    );
    expect(list({ status: "all" }).length).toBe(2);

    const agentSession = callTool(db, agent, "brief_comment_create", {
      briefId: brief.id,
      field: "context",
      title: "Agent topic",
      body: "Agent question",
    }, binding) as { session: { id: string } };
    expect(list()).toEqual([]);
    expect(list({ status: "read" }).map((session) => session.id)).toContain(agentSession.session.id);
    expect(list({ status: "all" }).length).toBe(3);

    const error = expectStateError(() => list({ status: "bogus" }));
    expect(error.code).toBe("comment_status_invalid");
    expect(error.kind).toBe("needs_user");
  });
});
