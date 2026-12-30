import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import {
  createBriefComment,
  dropBrief,
  listBriefComments,
  markBriefDone,
  replyBriefComment,
  resolveBriefComment,
  startRun,
  wrapRun,
} from "../../src/state/machine.ts";
import { StateError } from "../../src/state/errors.ts";
import { callTool, tools } from "../../src/mcp/tools.ts";
import { TOOL_NAMES } from "../../src/mcp/tool-names.ts";
import {
  createBrief,
  createProject,
  createVerifyItem,
  getVerifyItem,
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

describe("brief comments", () => {
  it("AC-2 lets human and agent comment and reply on draft and ready, and restricts resolve to human", () => {
    const { db, brief, project } = setup();
    const draft = createBrief(db, { projectId: project.id, slug: "draft", task: "Draft task", why: "Draft why" });

    const humanDraft = createBriefComment(db, draft.id, { field: "task", body: "Sharpen this" }, human);
    expect(humanDraft.origin).toBe("human");
    expect(humanDraft.parentId).toBeNull();

    const agentReady = createBriefComment(
      db,
      brief.id,
      { field: "why", body: "Is this why still true?", quote: "reason" },
      agent,
    );
    expect(agentReady.origin).toBe("agent");

    const humanReply = replyBriefComment(db, agentReady.id, "Yes, keep it", human);
    const agentReply = replyBriefComment(db, agentReady.id, "Updated the why", agent);
    expect(humanReply.parentId).toBe(agentReady.id);
    expect(agentReply.origin).toBe("agent");

    const resolved = resolveBriefComment(db, agentReady.id, human);
    expect(resolved.resolvedAt).not.toBeNull();

    const agentResolve = expectStateError(() => resolveBriefComment(db, humanDraft.id, agent));
    expect(agentResolve.code).toBe("human_only");
    expect(agentResolve.kind).toBe("needs_user");

    const resolveReply = expectStateError(() => resolveBriefComment(db, humanReply.id, human));
    expect(resolveReply.code).toBe("comment_target_invalid");

    const replyResolved = expectStateError(() => replyBriefComment(db, agentReady.id, "late reply", agent));
    expect(replyResolved.code).toBe("comment_resolved");
  });

  it("AC-2 rejects empty bodies and rejects all comment mutations on dropped and done briefs", () => {
    const { db, brief, project } = setup();
    const draft = createBrief(db, { projectId: project.id, slug: "closed", task: "Task", why: "Why" });
    const comment = createBriefComment(db, draft.id, { field: "task", body: "Keep" }, human);
    const empty = expectStateError(() => createBriefComment(db, draft.id, { field: "task", body: "   " }, human));
    expect(empty.code).toBe("comment_body_required");
    const emptyReply = expectStateError(() => replyBriefComment(db, comment.id, " ", human));
    expect(emptyReply.code).toBe("comment_body_required");

    const dropped = createBrief(db, { projectId: project.id, slug: "dropped", task: "T", why: "W" });
    const droppedComment = createBriefComment(db, dropped.id, { field: "task", body: "Keep" }, human);
    dropBrief(db, dropped.id, human);
    expect(expectStateError(() => createBriefComment(db, dropped.id, { field: "task", body: "x" }, human)).code).toBe(
      "brief_dropped",
    );
    expect(expectStateError(() => replyBriefComment(db, droppedComment.id, "x", human)).code).toBe("brief_dropped");
    expect(expectStateError(() => resolveBriefComment(db, droppedComment.id, human)).code).toBe("brief_dropped");

    const run = startRun(db, brief.id, human);
    wrapRun(db, run.id, human, { declareEmpty: true });
    markBriefDone(db, brief.id, human);
    expect(expectStateError(() => createBriefComment(db, brief.id, { field: "task", body: "x" }, human)).code).toBe(
      "brief_done",
    );
  });

  it("AC-3 rejects invalid targets and computes quoteStale on read", () => {
    const { db, brief, project } = setup([
      { code: "V1", group: "agent", text: "works" },
      { code: "V2", group: "agent", text: "other" },
    ]);
    const other = createBrief(db, { projectId: project.id, slug: "other", task: "Other", why: "Other" });
    const verify = createVerifyItem(db, { briefId: other.id, code: "V9", group: "agent", text: "elsewhere" });
    const item = db.query("SELECT id FROM verify_items WHERE brief_id = ? ORDER BY code LIMIT 1").get(brief.id) as {
      id: string;
    };

    const noTarget = expectStateError(() => createBriefComment(db, brief.id, { body: "x" }, human));
    expect(noTarget.code).toBe("comment_target_invalid");
    const bothTargets = expectStateError(() =>
      createBriefComment(db, brief.id, { field: "task", itemId: item.id, body: "x" }, human),
    );
    expect(bothTargets.code).toBe("comment_target_invalid");
    const badField = expectStateError(() =>
      createBriefComment(db, brief.id, { field: "slug", body: "x" }, human),
    );
    expect(badField.code).toBe("comment_target_invalid");
    const foreignItem = expectStateError(() =>
      createBriefComment(db, brief.id, { itemId: verify.id, body: "x" }, human),
    );
    expect(foreignItem.code).toBe("comment_target_invalid");

    const top = createBriefComment(db, brief.id, { field: "task", quote: "thing", body: "note" }, human);
    const reply = replyBriefComment(db, top.id, "answer", agent);
    const replyOfReply = expectStateError(() => replyBriefComment(db, reply.id, "nested", agent));
    expect(replyOfReply.code).toBe("comment_target_invalid");
    const missing = expectStateError(() => replyBriefComment(db, "missing", "x", agent));
    expect(missing.code).toBe("comment_not_found");
    const missingResolve = expectStateError(() => resolveBriefComment(db, "missing", human));
    expect(missingResolve.code).toBe("comment_not_found");

    expect(listBriefComments(db, brief.id)[0]?.quoteStale).toBe(false);
    updateBriefFields(db, brief.id, { task: "Another task" });
    expect(listBriefComments(db, brief.id)[0]?.quoteStale).toBe(true);

    const onVerify = createBriefComment(db, brief.id, { itemId: item.id, quote: "works", body: "evidence" }, agent);
    expect(listBriefComments(db, brief.id).find((thread) => thread.id === onVerify.id)?.quoteStale).toBe(false);
    updateVerifyItem(db, item.id, { text: "changed text" });
    expect(listBriefComments(db, brief.id).find((thread) => thread.id === onVerify.id)?.quoteStale).toBe(true);
    expect(getVerifyItem(db, item.id)?.text).toBe("changed text");

    const noQuote = createBriefComment(db, brief.id, { field: "why", body: "plain" }, human);
    expect(listBriefComments(db, brief.id).find((thread) => thread.id === noQuote.id)?.quoteStale).toBe(false);
    expect(listBriefComments(db, other.id)).toEqual([]);
  });

  it("AC-4 exposes three comment tools to the agent and has no MCP resolve tool", () => {
    const { db, brief } = setup();
    expect(TOOL_NAMES.length).toBe(14);
    expect(TOOL_NAMES).toContain("brief_comment_list");
    expect(TOOL_NAMES).toContain("brief_comment_create");
    expect(TOOL_NAMES).toContain("brief_comment_reply");
    expect(tools.some((tool) => tool.name.includes("resolve"))).toBe(false);

    const created = callTool(
      db,
      agent,
      "brief_comment_create",
      { briefId: brief.id, field: "task", quote: "thing", body: "Agent question" },
    ) as { id: string; origin: string };
    expect(created.origin).toBe("agent");

    const replied = callTool(db, agent, "brief_comment_reply", { commentId: created.id, body: "Agent follow up" }) as {
      id: string;
      parentId: string | null;
    };
    expect(replied.parentId).toBe(created.id);

    const listed = callTool(db, agent, "brief_comment_list", { briefId: brief.id, status: "all" }) as {
      id: string;
      replies: { id: string }[];
      quoteStale: boolean;
    }[];
    expect(listed.length).toBe(1);
    expect(listed[0].id).toBe(created.id);
    expect(listed[0].replies.length).toBe(1);
    expect(listed[0].quoteStale).toBe(false);
  });

  it("AC-7 filters comment threads by unread, read and all", () => {
    const { db, brief } = setup();
    const list = (args: Record<string, unknown> = {}) =>
      callTool(db, agent, "brief_comment_list", { briefId: brief.id, ...args }) as {
        id: string;
        replies: { id: string }[];
      }[];

    const first = createBriefComment(db, brief.id, { field: "task", body: "Human asks" }, human);
    expect(list().map((thread) => thread.id)).toEqual([first.id]);
    expect(list({ status: "read" })).toEqual([]);
    expect(list({ status: "all" }).length).toBe(1);

    replyBriefComment(db, first.id, "Agent answer", agent);
    expect(list()).toEqual([]);
    expect(list({ status: "read" }).map((thread) => thread.id)).toEqual([first.id]);
    expect(list({ status: "read" })[0].replies.length).toBe(1);

    replyBriefComment(db, first.id, "Human follow up", human);
    expect(list().map((thread) => thread.id)).toEqual([first.id]);
    expect(list({ status: "read" })).toEqual([]);

    replyBriefComment(db, first.id, "Agent second answer", agent);
    expect(list()).toEqual([]);

    const second = createBriefComment(db, brief.id, { field: "why", body: "Resolve me" }, human);
    expect(list().map((thread) => thread.id)).toEqual([second.id]);
    resolveBriefComment(db, second.id, human);
    expect(list()).toEqual([]);
    expect(list({ status: "read" }).map((thread) => thread.id)).toEqual([first.id, second.id]);
    expect(list({ status: "all" }).length).toBe(2);

    const third = callTool(db, agent, "brief_comment_create", {
      briefId: brief.id,
      field: "context",
      body: "Agent question",
    }) as { id: string };
    expect(list()).toEqual([]);
    expect(list({ status: "read" }).map((thread) => thread.id)).toContain(third.id);
    expect(list({ status: "all" }).length).toBe(3);

    const error = expectStateError(() => list({ status: "bogus" }));
    expect(error.code).toBe("comment_status_invalid");
    expect(error.kind).toBe("needs_user");
  });
});
