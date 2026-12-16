import { createInterface } from "node:readline";
import { appendFileSync } from "node:fs";
import { TOOL_NAMES } from "./tool-names.ts";
import { openRuntime } from "../runtime.ts";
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
import {
  addAgentJournal,
  attachSessionToRun,
  startRun,
  transitionVerify,
  updateBrief,
  wrapRun,
} from "../state/machine.ts";
import { StateError } from "../state/errors.ts";
import type { Actor } from "../types.ts";

const db = openRuntime();
const agent: Actor = { kind: "agent", id: "mcp" };

type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: string | number;
  method: string;
  params?: Record<string, unknown>;
};

function send(payload: unknown): void {
  process.stdout.write(JSON.stringify(payload) + "\n");
}

function result(id: string | number | undefined, value: unknown): void {
  send({ jsonrpc: "2.0", id, result: value });
}

function rpcError(id: string | number | undefined, code: number, message: string): void {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

function toolResult(id: string | number | undefined, value: unknown, isError = false): void {
  result(id, {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
    isError,
  });
}

function failure(id: string | number | undefined, error: unknown): void {
  if (error instanceof StateError) {
    toolResult(
      id,
      {
        ok: false,
        code: error.code,
        kind: error.kind,
        message: error.message,
        item_id: error.itemId,
        issues: error.issues,
      },
      true,
    );
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  toolResult(id, { ok: false, message }, true);
}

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
    name: "run_start",
    description: "Open a run for a ready brief.",
    inputSchema: {
      type: "object",
      properties: {
        briefId: { type: "string" },
        cwd: { type: "string" },
        branch: { type: "string" },
        host: { type: "string" },
      },
      required: ["briefId"],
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
      properties: { runId: { type: "string" }, declareEmpty: { type: "boolean" } },
      required: ["runId"],
    },
  },
];

const toolNames = new Set(tools.map((tool) => tool.name));
if (tools.length !== TOOL_NAMES.length || TOOL_NAMES.some((name) => !toolNames.has(name))) {
  throw new Error("MCP tool list does not match TOOL_NAMES");
}

function callTool(name: string, args: Record<string, unknown>): unknown {
  switch (name) {
    case "brief_list":
      return listBriefs(db, args.projectId as string | undefined);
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
      const verify = (args.verify ?? []) as { code: string; group: "agent" | "human"; text: string }[];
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
        agent,
        args.reason as string | undefined,
      );
    case "brief_submit": {
      const brief = getBrief(db, String(args.briefId));
      if (!brief) throw new StateError("brief_not_found", "needs_user", "brief not found");
      if (brief.status !== "draft") {
        throw new StateError("brief_not_draft", "needs_user", "Only a draft brief can be submitted");
      }
      return { status: "needs_user", message: "Ask the human to approve the brief in the CLI or panel." };
    }
    case "run_start":
      return startRun(db, String(args.briefId), agent, {
        cwd: args.cwd as string | undefined,
        branch: args.branch as string | undefined,
        host: args.host as string | undefined,
      });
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
        agent,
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
        agent,
      );
    case "wrap_request":
      try {
        return { ok: true, run: wrapRun(db, String(args.runId), agent, { declareEmpty: Boolean(args.declareEmpty) }) };
      } catch (error) {
        if (error instanceof StateError) {
          return { ok: false, code: error.code, kind: error.kind, issues: error.issues };
        }
        throw error;
      }
    default:
      throw new Error(`unknown tool ${name}`);
  }
}

const rl = createInterface({ input: process.stdin });

rl.on("line", async (line) => {
  if (!line.trim()) return;
  let request: JsonRpcRequest;
  try {
    request = JSON.parse(line);
  } catch {
    rpcError(undefined, -32700, "parse error");
    return;
  }

  const id = request.id;
  if (request.method === "initialize") {
    result(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "runemark", version: "0.0.0" },
    });
    return;
  }
  if (request.method === "notifications/initialized") return;
  if (request.method === "ping") {
    result(id, {});
    return;
  }
  if (request.method === "tools/list") {
    result(id, { tools });
    return;
  }
  if (request.method === "tools/call") {
    const params = request.params ?? {};
    if (process.env.RUNEMARK_MCP_LOG) {
      try {
        appendFileSync(
          process.env.RUNEMARK_MCP_LOG,
          JSON.stringify({ name: params.name, arguments: params.arguments ?? {} }) + "\n",
        );
      } catch {
        // Logging is an eval aid, never a reason to fail a tool call.
      }
    }
    try {
      const value = await callTool(String(params.name), (params.arguments ?? {}) as Record<string, unknown>);
      toolResult(id, value);
    } catch (error) {
      failure(id, error);
    }
    return;
  }
  rpcError(id, -32601, `method not found: ${request.method}`);
});
