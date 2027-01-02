import type { Database } from "bun:sqlite";
import { TOOL_NAMES } from "./tool-names.ts";
import {
  addAgentJournal,
  addCommentSessionComment,
  createCommentSession,
  listCommentSessions,
  submitBrief,
  transitionVerify,
  updateBrief,
  wrapRun,
} from "../state/machine.ts";
import { StateError } from "../state/errors.ts";
import { assertToolBinding } from "./binding.ts";
import { BINDING_MISSING_MESSAGE, type BindingScope } from "./scope.ts";
import {
  createBrief,
  createVerifyItem,
  getBrief,
  getRun,
  listBriefs,
  listJournalByBrief,
  listJournalByRun,
  listRunsByBrief,
  listSessionsByRun,
  listVerifyByBrief,
  staleRefsForEntry,
} from "../store/queries.ts";
import type { Actor } from "../types.ts";

const tools = [
  {
    name: "brief_list",
    description: "List briefs, optionally filtered by project.",
    inputSchema: { type: "object", properties: { projectId: { type: "string" } } },
  },
  {
    name: "brief_get",
    description: "Read one brief with its verify items, runs, and journal.",
    inputSchema: {
      type: "object",
      properties: { briefId: { type: "string" } },
      required: ["briefId"],
    },
  },
  {
    name: "brief_create",
    description: "Create a draft brief in a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        slug: { type: "string" },
        task: { type: "string" },
        why: { type: "string" },
        context: { type: "string" },
        out: { type: "string" },
        open: { type: "string" },
        verify: {
          type: "array",
          items: {
            type: "object",
            properties: {
              code: { type: "string" },
              group: { type: "string", enum: ["agent", "human"] },
              text: { type: "string" },
            },
            required: ["code", "group", "text"],
          },
        },
      },
      required: ["projectId", "slug", "task", "why"],
    },
  },
  {
    name: "brief_update",
    description: "Edit a brief. With an active run, a reason is required.",
    inputSchema: {
      type: "object",
      properties: {
        briefId: { type: "string" },
        patch: { type: "object" },
        reason: { type: "string" },
      },
      required: ["briefId", "patch"],
    },
  },
  {
    name: "brief_submit",
    description: "Ask the human to review a draft brief. The agent cannot approve it.",
    inputSchema: {
      type: "object",
      properties: { briefId: { type: "string" } },
      required: ["briefId"],
    },
  },
  {
    name: "brief_comment_list",
    description:
      "List comment sessions on a brief with comments, events and quoteStale flags. Defaults to unread sessions: open with the latest comment from the human.",
    inputSchema: {
      type: "object",
      properties: {
        briefId: { type: "string" },
        status: { type: "string", enum: ["unread", "read", "all"], default: "unread" },
      },
      required: ["briefId"],
    },
  },
  {
    name: "brief_comment_create",
    description:
      "Start a new comment session on a draft or ready brief with a title and first comment. Give exactly one target: field or itemId. The agent cannot close or reopen sessions.",
    inputSchema: {
      type: "object",
      properties: {
        briefId: { type: "string" },
        field: { type: "string", enum: ["task", "why", "context", "out", "open"] },
        itemId: { type: "string" },
        title: { type: "string" },
        body: { type: "string" },
        quote: { type: "string" },
        mentions: {
          type: "array",
          items: {
            type: "object",
            properties: { kind: { type: "string", enum: ["comment", "session"] }, id: { type: "string" } },
            required: ["kind", "id"],
          },
        },
      },
      required: ["briefId", "title", "body"],
    },
  },
  {
    name: "brief_comment_add",
    description:
      "Add a flat comment to an open comment session. Mentions can target a comment in the same session or another session in the brief. The agent cannot close a session.",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        body: { type: "string" },
        quote: { type: "string" },
        mentions: {
          type: "array",
          items: {
            type: "object",
            properties: { kind: { type: "string", enum: ["comment", "session"] }, id: { type: "string" } },
            required: ["kind", "id"],
          },
        },
      },
      required: ["sessionId", "body"],
    },
  },
  {
    name: "run_get",
    description: "Read one run, including its sessions.",
    inputSchema: {
      type: "object",
      properties: { runId: { type: "string" } },
      required: ["runId"],
    },
  },
  {
    name: "run_list",
    description: "List runs of one brief, newest first.",
    inputSchema: {
      type: "object",
      properties: { briefId: { type: "string" } },
      required: ["briefId"],
    },
  },
  {
    name: "journal_add",
    description: "Append a decision, correction, constraint, or dead end.",
    inputSchema: {
      type: "object",
      properties: {
        briefId: { type: "string" },
        runId: { type: "string" },
        type: { type: "string", enum: ["decision", "correction", "constraint", "dead_end"] },
        refs: { type: "array", items: { type: "string" } },
        decision: { type: "string" },
        why: { type: "string" },
        rejected: { type: "string" },
        evidence: { type: "string" },
      },
      required: ["briefId", "runId", "type", "refs", "decision", "why"],
    },
  },
  {
    name: "journal_search",
    description: "Search journal entries by brief, run, reference, or type.",
    inputSchema: {
      type: "object",
      properties: {
        briefId: { type: "string" },
        runId: { type: "string" },
        ref: { type: "string" },
        type: { type: "string" },
      },
    },
  },
  {
    name: "verify_update",
    description: "Update one verify item. The agent cannot close human items.",
    inputSchema: {
      type: "object",
      properties: {
        itemId: { type: "string" },
        to: {
          type: "string",
          enum: ["chưa-làm", "đạt", "chưa-đạt", "chưa-kiểm", "chờ-human"],
        },
        evidence: { type: "string" },
        reason: { type: "string" },
      },
      required: ["itemId", "to"],
    },
  },
  {
    name: "wrap_request",
    description: "Ask the server to close a run. Returns issues when the run is not ready.",
    inputSchema: {
      type: "object",
      properties: { runId: { type: "string" } },
      required: ["runId"],
    },
  },
];

const toolNames = new Set(tools.map((tool) => tool.name));
if (tools.length !== TOOL_NAMES.length || TOOL_NAMES.some((name) => !toolNames.has(name))) {
  throw new Error("MCP tool list does not match TOOL_NAMES");
}

export function callTool(
  db: Database,
  actor: Actor,
  name: string,
  args: Record<string, unknown>,
  binding: BindingScope | null = null,
): unknown {
  if (!binding) {
    throw new StateError("binding_missing", "needs_user", BINDING_MISSING_MESSAGE);
  }
  assertToolBinding(db, binding, name, args);
  switch (name) {
    case "brief_list":
      return listBriefs(db, args.projectId === undefined ? binding.projectId : String(args.projectId));
    case "brief_get": {
      const brief = getBrief(db, String(args.briefId));
      if (!brief) return { ok: false, message: "brief not found" };
      return {
        brief,
        verify: listVerifyByBrief(db, brief.id),
        runs: listRunsByBrief(db, brief.id),
        journal: listJournalByBrief(db, brief.id),
      };
    }
    case "brief_create": {
      const brief = createBrief(db, {
        projectId: String(args.projectId),
        slug: String(args.slug),
        task: String(args.task),
        why: String(args.why),
        context: args.context as string | undefined,
        out: args.out as string | undefined,
        open: args.open as string | undefined,
      });
      const verify = (args.verify ?? []) as { code: string; group: "actor" | "human"; text: string }[];
      for (const item of verify) {
        createVerifyItem(db, { briefId: brief.id, ...item });
      }
      return brief;
    }
    case "brief_update":
      return updateBrief(
        db,
        String(args.briefId),
        (args.patch ?? {}) as never,
        actor,
        args.reason as string | undefined,
      );
    case "brief_submit": {
      submitBrief(db, String(args.briefId), actor);
      return { status: "needs_user", message: "Ask the human to approve the brief in the CLI or panel." };
    }
    case "brief_comment_list": {
      const status = args.status === undefined ? "unread" : String(args.status);
      return listCommentSessions(db, String(args.briefId), status as never);
    }
    case "brief_comment_create": {
      const session = createCommentSession(
        db,
        String(args.briefId),
        {
          field: args.field as string | undefined,
          itemId: args.itemId as string | undefined,
          title: args.title as string | undefined,
          body: args.body as string | undefined,
          quote: args.quote as string | undefined,
          mentions: args.mentions,
        },
        actor,
      );
      return { session, comment: session.comments[0] };
    }
    case "brief_comment_add":
      return addCommentSessionComment(
        db,
        String(args.sessionId),
        { body: args.body, quote: args.quote, mentions: args.mentions },
        actor,
      );
    case "run_get": {
      const run = getRun(db, String(args.runId));
      if (!run) return { ok: false, message: "run not found" };
      return { run, sessions: listSessionsByRun(db, run.id) };
    }
    case "run_list":
      return listRunsByBrief(db, String(args.briefId));
    case "journal_add":
      return addAgentJournal(
        db,
        {
          briefId: String(args.briefId),
          runId: String(args.runId),
          type: args.type as "decision" | "correction" | "constraint" | "dead_end",
          refs: (args.refs ?? []) as string[],
          decision: String(args.decision),
          why: String(args.why),
          rejected: args.rejected as string | undefined,
          evidence: args.evidence as string | undefined,
        },
        actor,
      );
    case "journal_search": {
      if (!args.runId && !args.briefId) {
        throw new Error("journal_search needs briefId or runId");
      }
      const rows = args.runId
        ? listJournalByRun(db, String(args.runId))
        : listJournalByBrief(db, String(args.briefId));
      const filtered = rows.filter((entry) => {
        if (args.type && entry.type !== args.type) return false;
        if (args.ref && !entry.refs.some((ref) => ref.includes(String(args.ref)))) return false;
        return true;
      });
      return filtered.map((entry) => {
        const run = entry.runId ? getRun(db, entry.runId) : null;
        const stale = staleRefsForEntry(db, entry, run?.cwd || process.cwd());
        return stale.length ? { ...entry, stale } : entry;
      });
    }
    case "verify_update":
      return transitionVerify(
        db,
        String(args.itemId),
        args.to as never,
        { evidence: args.evidence as string | undefined, reason: args.reason as string | undefined },
        actor,
      );
    case "wrap_request":
      try {
        return { ok: true, run: wrapRun(db, String(args.runId), actor) };
      } catch (error) {
        if (error instanceof StateError) {
          return { ok: false, code: error.code, kind: error.kind, message: error.message, issues: error.issues };
        }
        throw error;
      }
    default:
      throw new Error(`unknown tool ${name}`);
  }
}

export { tools };
