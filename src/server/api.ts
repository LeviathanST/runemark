import type { Database } from "bun:sqlite";
import { TOOL_NAMES } from "../mcp/tool-names.ts";
import { callTool } from "../mcp/tools.ts";
import { resolveRequestBinding } from "../mcp/binding.ts";
import { pointerStateForBrief, pointerStateForProject, pointerStateForRun } from "../pointer.ts";
import {
  attachRunWithSessionCapability,
  attachSessionClaim,
  openOptionsForProject,
  releaseSession,
  reserveSession,
  touchSessionContext,
} from "../sessions.ts";
import {
  createBrief,
  createMachine,
  createProject,
  countOpenSessionsByBrief,
  findMachineByToken,
  getBrief,
  getJournal,
  getRun,
  listBriefs,
  listJournalByBrief,
  listJournalByRun,
  listMachines,
  listProjects,
  listRunsByBrief,
  listSessionsByRun,
  listVerifyByBrief,
  readRefView,
  recordAnchors,
  revokeMachine,
  staleRefsForEntry,
  addJournal,
} from "../store/queries.ts";
import {
  addCommentSessionComment,
  addVerifyItem,
  approveBrief,
  attachSessionToRun,
  closeCommentSession,
  createCommentSession,
  deleteBrief,
  deleteVerifyItem,
  dropBrief,
  editBriefByHuman,
  editVerifyDefinition,
  listCommentSessions,
  markBriefDone,
  reopenCommentSession,
  startRun,
  transitionVerify,
  unlockVerifyItem,
  wrapRun,
} from "../state/machine.ts";
import { StateError } from "../state/errors.ts";
import type { Actor, JournalEntry, JournalType } from "../types.ts";

const HUMAN_ONLY = "human_only";

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function tokenFrom(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (header?.startsWith("Bearer ")) return header.slice(7).trim();
  const url = new URL(request.url);
  return url.searchParams.get("token");
}

function actorFor(db: Database, request: Request): Actor | null {
  const token = tokenFrom(request);
  if (!token) return null;
  const machine = findMachineByToken(db, token);
  if (!machine) return null;
  return { kind: machine.role, id: machine.id };
}

function requireHuman(actor: Actor): void {
  if (actor.kind !== "human") {
    throw new StateError(HUMAN_ONLY, "needs_user", "This action requires a human token");
  }
}

function requireAgent(actor: Actor): void {
  if (actor.kind !== "agent") {
    throw new StateError("agent_only", "needs_user", "This action requires an agent token");
  }
}

function withStale(db: Database, entries: JournalEntry[]): unknown[] {
  return entries.map((entry) => {
    const run = entry.runId ? getRun(db, entry.runId) : null;
    const stale = staleRefsForEntry(db, entry, run?.cwd || process.cwd());
    return stale.length ? { ...entry, stale } : entry;
  });
}

export type ApiHandler = (request: Request) => Promise<Response>;

export function createApi(db: Database, panelHtml: string = ""): ApiHandler {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const parts = path.split("/").filter(Boolean);

    if (method === "GET" && path === "/") {
      return new Response(panelHtml, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (method === "GET" && path === "/api/health") {
      return json({ ok: true });
    }
    if (!path.startsWith("/api/")) return json({ ok: false, message: "not found" }, 404);

    const actor = actorFor(db, request);

    try {
      if (method === "POST" && path === "/api/sessions/attach") {
        const body = (await request.json()) as { key?: string; sessionId?: string; hostRef?: string };
        const session = attachSessionClaim(db, {
          key: String(body.key ?? ""),
          sessionId: String(body.sessionId ?? ""),
          hostRef: body.hostRef === undefined ? undefined : String(body.hostRef),
        });
        return json({ ok: true, session });
      }

      if (method === "POST" && path === "/api/sessions/context") {
        const body = (await request.json()) as { key?: string; sessionId?: string; runId?: string };
        const context = touchSessionContext(db, {
          key: String(body.key ?? ""),
          sessionId: String(body.sessionId ?? ""),
          runId: body.runId === undefined ? undefined : String(body.runId),
        });
        const state = context.run
          ? pointerStateForRun(db, context.run.id)
          : context.brief
            ? pointerStateForBrief(db, context.brief.id)
            : pointerStateForProject(db, context.session.projectId);
        return json({
          ok: true,
          phase: state.phase,
          changed: Boolean(state.changed),
          pointer: state.text,
          briefId: context.session.briefId,
          runId: context.run?.id ?? null,
        });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "runs" && parts[3] === "attach") {
        const body = (await request.json()) as { sessionId?: string; hostRef?: string; key?: string };
        if (typeof body.key === "string" && body.key.trim()) {
          return json({
            ok: true,
            result: attachRunWithSessionCapability(db, {
              key: body.key.trim(),
              sessionId: String(body.sessionId ?? ""),
              runId: parts[2],
              hostRef: body.hostRef === undefined ? undefined : String(body.hostRef),
            }),
          });
        }
        if (!actor) return json({ ok: false, message: "missing or invalid token" }, 401);
        return json({
          ok: true,
          result: attachSessionToRun(db, parts[2], String(body.sessionId ?? ""), String(body.hostRef ?? "")),
        });
      }

      if (!actor) return json({ ok: false, message: "missing or invalid token" }, 401);

      if (method === "GET" && path === "/api/state") {
        requireHuman(actor);
        const openSessions = countOpenSessionsByBrief(db);
        return json({
          ok: true,
          briefs: listBriefs(db).map((brief) => ({ ...brief, openSessions: openSessions.get(brief.id) ?? 0 })),
        });
      }

      if (method === "GET" && path === "/api/projects") {
        requireHuman(actor);
        return json({ ok: true, projects: listProjects(db) });
      }

      if (method === "POST" && path === "/api/projects") {
        requireHuman(actor);
        const body = (await request.json()) as { remote?: string; rootCommit?: string; name?: string };
        return json({
          ok: true,
          project: createProject(db, {
            remote: String(body.remote ?? ""),
            rootCommit: body.rootCommit,
            name: body.name,
          }),
        });
      }

      if (method === "POST" && path === "/api/briefs") {
        requireHuman(actor);
        const body = (await request.json()) as Record<string, string | undefined>;
        return json({
          ok: true,
          brief: createBrief(db, {
            projectId: String(body.projectId ?? ""),
            slug: String(body.slug ?? ""),
            task: String(body.task ?? ""),
            why: String(body.why ?? ""),
            context: body.context,
            out: body.out,
            open: body.open,
          }),
        });
      }

      if (method === "GET" && parts.length === 3 && parts[1] === "briefs") {
        const brief = getBrief(db, parts[2]);
        if (!brief) return json({ ok: false, message: "brief not found" }, 404);
        return json({
          ok: true,
          brief,
          verify: listVerifyByBrief(db, brief.id),
          runs: listRunsByBrief(db, brief.id),
          journal: withStale(db, listJournalByBrief(db, brief.id)),
          commentSessions: listCommentSessions(db, brief.id, "all"),
        });
      }

      if (method === "GET" && parts.length === 4 && parts[1] === "briefs" && parts[3] === "runs") {
        return json({ ok: true, runs: listRunsByBrief(db, parts[2]) });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "briefs" && parts[3] === "approve") {
        requireHuman(actor);
        return json({ ok: true, brief: approveBrief(db, parts[2], actor) });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "briefs" && parts[3] === "edit") {
        const body = (await request.json()) as Record<string, string | undefined>;
        const patch: Record<string, string> = {};
        for (const field of ["slug", "task", "why", "context", "out", "open"] as const) {
          if (body[field] !== undefined) patch[field] = String(body[field]);
        }
        return json({
          ok: true,
          brief: editBriefByHuman(db, parts[2], patch, String(body.reason ?? ""), actor),
        });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "briefs" && parts[3] === "drop") {
        requireHuman(actor);
        return json({ ok: true, brief: dropBrief(db, parts[2], actor) });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "briefs" && parts[3] === "done") {
        requireHuman(actor);
        return json({ ok: true, brief: markBriefDone(db, parts[2], actor) });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "briefs" && parts[3] === "comment-sessions") {
        requireHuman(actor);
        const body = (await request.json()) as {
          field?: string;
          itemId?: string;
          title?: string;
          body?: string;
          quote?: string;
          mentions?: unknown;
        };
        const session = createCommentSession(
          db,
          parts[2],
          {
            field: body.field,
            itemId: body.itemId,
            title: body.title,
            body: body.body,
            quote: body.quote,
            mentions: body.mentions,
          },
          actor,
        );
        return json({ ok: true, session, comment: session.comments[0] });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "comment-sessions" && parts[3] === "comments") {
        requireHuman(actor);
        const body = (await request.json()) as { body?: string; quote?: string; mentions?: unknown };
        return json({
          ok: true,
          comment: addCommentSessionComment(
            db,
            parts[2],
            { body: body.body, quote: body.quote, mentions: body.mentions },
            actor,
          ),
        });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "comment-sessions" && parts[3] === "close") {
        requireHuman(actor);
        return json({ ok: true, session: closeCommentSession(db, parts[2], actor) });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "comment-sessions" && parts[3] === "reopen") {
        requireHuman(actor);
        return json({ ok: true, session: reopenCommentSession(db, parts[2], actor) });
      }

      if (method === "DELETE" && parts.length === 3 && parts[1] === "briefs") {
        requireHuman(actor);
        deleteBrief(db, parts[2], actor);
        return json({ ok: true });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "briefs" && parts[3] === "verify") {
        const body = (await request.json()) as {
          code?: string;
          group?: "agent" | "human";
          text?: string;
          reason?: string;
        };
        return json({
          ok: true,
          item: addVerifyItem(
            db,
            parts[2],
            {
              code: String(body.code ?? ""),
              group: body.group === "human" ? "human" : "agent",
              text: String(body.text ?? ""),
            },
            body.reason,
            actor,
          ),
        });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "briefs" && parts[3] === "journal") {
        const body = (await request.json()) as {
          runId?: string | null;
          type?: JournalType;
          refs?: string[];
          decision?: string;
          why?: string;
          rejected?: string;
          evidence?: string;
        };
        const entry = addJournal(db, {
          briefId: parts[2],
          runId: body.runId ?? null,
          type: (body.type ?? "correction") as JournalType,
          origin: actor.kind,
          refs: body.refs ?? [],
          decision: body.decision ?? "",
          why: body.why ?? "",
          rejected: body.rejected ?? "",
          evidence: body.evidence ?? "",
        });
        const run = entry.runId ? getRun(db, entry.runId) : null;
        recordAnchors(db, entry.id, entry.refs, run?.cwd || process.cwd());
        return json({ ok: true, entry });
      }

      if (method === "POST" && path === "/api/runs") {
        const body = (await request.json()) as { briefId?: string; cwd?: string; branch?: string; host?: string };
        return json({
          ok: true,
          run: startRun(db, String(body.briefId ?? ""), actor, {
            cwd: body.cwd,
            branch: body.branch,
            host: body.host,
          }),
        });
      }

      if (method === "GET" && parts.length === 3 && parts[1] === "runs") {
        const run = getRun(db, parts[2]);
        if (!run) return json({ ok: false, message: "run not found" }, 404);
        return json({
          ok: true,
          run,
          sessions: listSessionsByRun(db, run.id),
          verify: listVerifyByBrief(db, run.briefId),
          journal: withStale(db, listJournalByRun(db, run.id)),
        });
      }

      if (method === "GET" && parts.length === 4 && parts[1] === "runs" && parts[3] === "journal") {
        return json({ ok: true, journal: withStale(db, listJournalByRun(db, parts[2])) });
      }

      if (method === "GET" && parts.length === 4 && parts[1] === "journal" && parts[3] === "ref") {
        requireHuman(actor);
        const entry = getJournal(db, parts[2]);
        if (!entry) return json({ ok: false, message: "journal not found" }, 404);
        const ref = url.searchParams.get("ref") || "";
        if (!ref) return json({ ok: false, message: "missing ref" }, 400);
        const run = entry.runId ? getRun(db, entry.runId) : null;
        const baseDir = run?.cwd || process.cwd();
        return json({ ok: true, ref, ...readRefView(db, entry.id, ref, baseDir) });
      }

      if (method === "GET" && parts.length === 4 && parts[1] === "runs" && parts[3] === "pointer") {
        const state = pointerStateForRun(db, parts[2]);
        return json({ ok: true, phase: state.phase, changed: Boolean(state.changed), pointer: state.text });
      }

      if (method === "GET" && parts.length === 4 && parts[1] === "briefs" && parts[3] === "pointer") {
        const state = pointerStateForBrief(db, parts[2]);
        return json({ ok: true, phase: state.phase, changed: false, pointer: state.text });
      }

      if (method === "GET" && parts.length === 4 && parts[1] === "projects" && parts[3] === "pointer") {
        const state = pointerStateForProject(db, parts[2]);
        return json({ ok: true, phase: state.phase, changed: false, pointer: state.text });
      }

      if (method === "GET" && parts.length === 4 && parts[1] === "projects" && parts[3] === "open-options") {
        requireHuman(actor);
        const options = openOptionsForProject(db, parts[2]);
        if (!options) return json({ ok: false, message: "project not found" }, 404);
        return json({ ok: true, ...options });
      }

      if (method === "POST" && path === "/api/sessions/reserve") {
        requireHuman(actor);
        const body = (await request.json()) as {
          hostRef?: string;
          projectId?: string;
          briefId?: string | null;
          takeover?: boolean;
        };
        const result = reserveSession(db, {
          hostRef: String(body.hostRef ?? ""),
          projectId: String(body.projectId ?? ""),
          briefId: body.briefId ? String(body.briefId) : null,
          takeover: Boolean(body.takeover),
        });
        return json({
          ok: true,
          sessionKey: result.sessionKey,
          session: result.session,
          resume: result.resume,
        });
      }

      if (method === "POST" && path === "/api/sessions/release") {
        requireHuman(actor);
        const body = (await request.json()) as { key?: string };
        releaseSession(db, String(body.key ?? ""));
        return json({ ok: true });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "runs" && parts[3] === "wrap") {
        const body = (await request.json()) as { declareEmpty?: boolean };
        try {
          return json({ ok: true, run: wrapRun(db, parts[2], actor, { declareEmpty: Boolean(body.declareEmpty) }) });
        } catch (error) {
          if (error instanceof StateError) {
            return json({ ok: false, code: error.code, kind: error.kind, message: error.message, issues: error.issues });
          }
          throw error;
        }
      }

      if (method === "POST" && parts.length === 3 && parts[1] === "verify") {
        const body = (await request.json()) as { to?: string; evidence?: string; reason?: string };
        return json({
          ok: true,
          item: transitionVerify(
            db,
            parts[2],
            (body.to ?? "") as never,
            { evidence: body.evidence, reason: body.reason },
            actor,
          ),
        });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "verify" && parts[3] === "unlock") {
        const body = (await request.json()) as { reason?: string };
        return json({ ok: true, item: unlockVerifyItem(db, parts[2], String(body.reason ?? ""), actor) });
      }

      if (method === "POST" && parts.length === 4 && parts[1] === "verify" && parts[3] === "edit") {
        const body = (await request.json()) as { text?: string; group?: "agent" | "human"; reason?: string };
        const patch: { text?: string; group?: "agent" | "human" } = {};
        if (body.text !== undefined) patch.text = String(body.text);
        if (body.group !== undefined) patch.group = body.group;
        return json({
          ok: true,
          item: editVerifyDefinition(db, parts[2], patch, body.reason, actor),
        });
      }

      if (method === "DELETE" && parts.length === 3 && parts[1] === "verify") {
        const body = (await request.json()) as { reason?: string };
        deleteVerifyItem(db, parts[2], body.reason, actor);
        return json({ ok: true });
      }

      if (method === "POST" && parts.length === 3 && parts[1] === "tools") {
        const name = parts[2];
        if (!(TOOL_NAMES as readonly string[]).includes(name)) {
          return json({ ok: false, message: `unknown tool ${name}` }, 404);
        }
        try {
          requireAgent(actor);
          const binding = resolveRequestBinding(db, request.headers);
          const body = (await request.json()) as Record<string, unknown>;
          return json({ ok: true, result: callTool(db, actor, name, body, binding) });
        } catch (error) {
          if (error instanceof StateError) {
            return json({
              ok: false,
              code: error.code,
              kind: error.kind,
              message: error.message,
              item_id: error.itemId,
              issues: error.issues,
            });
          }
          throw error;
        }
      }

      if (method === "POST" && path === "/api/machines") {
        requireHuman(actor);
        const body = (await request.json()) as { label?: string };
        const created = createMachine(db, { label: String(body.label ?? "agent"), role: "agent" });
        return json({ ok: true, machine: created.machine, token: created.token });
      }

      if (method === "GET" && path === "/api/machines") {
        requireHuman(actor);
        return json({ ok: true, machines: listMachines(db) });
      }

      if (method === "DELETE" && parts.length === 3 && parts[1] === "machines") {
        requireHuman(actor);
        revokeMachine(db, parts[2]);
        return json({ ok: true });
      }

      return json({ ok: false, message: "not found" }, 404);
    } catch (error) {
      if (error instanceof StateError) {
        return json({
          ok: false,
          code: error.code,
          kind: error.kind,
          message: error.message,
          item_id: error.itemId,
          issues: error.issues,
        });
      }
      return json({ ok: false, message: error instanceof Error ? error.message : String(error) }, 400);
    }
  };
}
