import type { Database } from "bun:sqlite";
import { StateError } from "../state/errors.ts";
import {
  findAgentSessionsByHostSessionId,
  findLatestRunForSession,
  getActiveRun,
  getBrief,
  getCommentSession,
  getProject,
  getRun,
  getVerifyItem,
} from "../store/queries.ts";
import { isSessionLive, sessionLeaseMs } from "../sessions.ts";
import {
  BINDING_HEADERS,
  BINDING_MISSING_MESSAGE,
  type BindingPhase,
  type BindingScope,
} from "./scope.ts";

function bindingMissing(message = BINDING_MISSING_MESSAGE): never {
  throw new StateError("binding_missing", "needs_user", message);
}

function bindingMismatch(message: string): never {
  throw new StateError("binding_mismatch", "needs_user", message);
}

function headerValue(headers: Headers, name: string): string | null {
  const value = headers.get(name);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function parseHeaderScope(headers: Headers): BindingScope | null {
  const projectId = headerValue(headers, BINDING_HEADERS.projectId);
  const briefId = headerValue(headers, BINDING_HEADERS.briefId);
  const runId = headerValue(headers, BINDING_HEADERS.runId);
  const phaseValue = headerValue(headers, BINDING_HEADERS.phase)?.toLowerCase() ?? null;
  if (!projectId && !briefId && !runId && !phaseValue) return null;
  if (!projectId) {
    bindingMissing("Incomplete Runemark binding scope. Run `runemark open` to bind this session.");
  }
  if (phaseValue && phaseValue !== "briefing" && phaseValue !== "run") {
    bindingMismatch("Invalid Runemark binding scope phase. Run `runemark open` to bind this session.");
  }
  const phase = (phaseValue ?? (runId ? "run" : "briefing")) as BindingPhase;
  return { projectId, briefId, runId, phase, source: "env" };
}

function validateStaticScope(db: Database, scope: BindingScope): BindingScope {
  const project = getProject(db, scope.projectId);
  if (!project) {
    bindingMismatch("Bound project was not found. Run `runemark open` to bind this session again.");
  }
  let briefId = scope.briefId;
  if (briefId) {
    const brief = getBrief(db, briefId);
    if (!brief || brief.projectId !== project.id) {
      bindingMismatch("Bound brief is not part of the bound project. Run `runemark open` to bind this session again.");
    }
  }
  if (scope.runId) {
    const run = getRun(db, scope.runId);
    if (!run) {
      bindingMismatch("Bound run was not found. Run `runemark open` to bind this session again.");
    }
    if (!briefId) briefId = run.briefId;
    if (run.briefId !== briefId) {
      bindingMismatch("Bound run is not part of the bound brief. Run `runemark open` to bind this session again.");
    }
    const brief = getBrief(db, briefId);
    if (!brief || brief.projectId !== project.id) {
      bindingMismatch("Bound run does not belong to the bound project. Run `runemark open` to bind this session again.");
    }
  }
  if (scope.phase === "run" && !scope.runId) {
    bindingMismatch("Run binding scope requires a bound run. Run `runemark open` on the active run.");
  }
  if (scope.phase === "briefing" && scope.runId) {
    bindingMismatch("Briefing binding scope cannot include a run. Run `runemark open` on the active run.");
  }
  return { ...scope, briefId };
}

function resolveHostSessionScope(db: Database, sessionId: string): BindingScope {
  const rows = findAgentSessionsByHostSessionId(db, sessionId);
  const ttlMs = sessionLeaseMs();
  const live = rows.filter((session) => isSessionLive(session, ttlMs));
  if (!live.length) {
    if (rows.length) {
      bindingMissing("Runemark session lease has expired. Run `runemark open` to resume this session.");
    }
    bindingMissing("Runemark session is not bound. Run `runemark open` to start or resume a bound session.");
  }
  if (live.length > 1) {
    const scopes = new Set(live.map((session) => `${session.projectId}|${session.briefId ?? ""}`));
    if (scopes.size > 1) {
      bindingMissing("Multiple live Runemark bindings match this session. Run `runemark open --takeover` or close the other session.");
    }
  }
  const session = live[0];
  const project = getProject(db, session.projectId);
  if (!project) {
    bindingMissing("Bound project was not found. Run `runemark open` to bind this session again.");
  }
  if (session.briefId) {
    const brief = getBrief(db, session.briefId);
    if (!brief || brief.projectId !== project.id) {
      bindingMissing("Bound brief was not found. Run `runemark open` to bind this session again.");
    }
  }
  let runId: string | null = null;
  let phase: BindingPhase = "briefing";
  if (session.briefId) {
    const active = getActiveRun(db, session.briefId);
    if (active) {
      runId = active.id;
      phase = "run";
    } else {
      const latest = findLatestRunForSession(db, sessionId);
      if (latest && latest.briefId === session.briefId) {
        runId = latest.id;
        phase = "run";
      }
    }
  }
  return {
    projectId: project.id,
    briefId: session.briefId,
    runId,
    phase,
    source: "host_session",
  };
}

export function resolveRequestBinding(db: Database, headers: Headers): BindingScope {
  const scope = parseHeaderScope(headers);
  if (scope) return validateStaticScope(db, scope);
  const hostSessionId = headerValue(headers, BINDING_HEADERS.hostSession);
  if (hostSessionId) return resolveHostSessionScope(db, hostSessionId);
  bindingMissing();
}

function requireProject(scope: BindingScope, name: string, raw: unknown): void {
  if (typeof raw !== "string" || raw !== scope.projectId) {
    bindingMismatch(`Tool ${name} must target the project bound to this session. Run \`runemark open\` for the right project.`);
  }
}

function requireBoundBrief(scope: BindingScope, name: string, raw: unknown): void {
  if (!scope.briefId || typeof raw !== "string" || raw !== scope.briefId) {
    bindingMismatch(`Tool ${name} must target the brief bound to this session. Run \`runemark open\` if the binding changed.`);
  }
}

function requireBoundRun(scope: BindingScope, name: string, raw: unknown): void {
  if (!scope.runId || typeof raw !== "string" || raw !== scope.runId) {
    bindingMismatch(`Tool ${name} must target the run bound to this session. Run \`runemark open\` if the binding changed.`);
  }
}

function requireRunPhase(scope: BindingScope, name: string): void {
  if (scope.phase !== "run") {
    bindingMismatch(`Tool ${name} is not available in briefing scope. Run \`runemark open\` on the approved run first.`);
  }
}

function requireBriefingPhase(scope: BindingScope, name: string): void {
  if (scope.phase !== "briefing") {
    bindingMismatch(`Tool ${name} is not available in run scope. Run \`runemark open\` on the bound briefing.`);
  }
}

export function assertToolBinding(
  db: Database,
  scope: BindingScope,
  name: string,
  args: Record<string, unknown>,
): void {
  switch (name) {
    case "brief_list":
      if (args.projectId !== undefined) requireProject(scope, name, args.projectId);
      return;
    case "brief_create":
      requireBriefingPhase(scope, name);
      if (scope.briefId) {
        bindingMismatch("This session is already bound to a brief. Use brief_update for the bound brief.");
      }
      requireProject(scope, name, args.projectId);
      return;
    case "brief_get":
      requireBoundBrief(scope, name, args.briefId);
      return;
    case "brief_update":
      requireBoundBrief(scope, name, args.briefId);
      return;
    case "brief_submit":
      requireBriefingPhase(scope, name);
      requireBoundBrief(scope, name, args.briefId);
      return;
    case "run_get":
    case "wrap_request":
      requireRunPhase(scope, name);
      requireBoundRun(scope, name, args.runId);
      return;
    case "run_list":
      requireRunPhase(scope, name);
      requireBoundBrief(scope, name, args.briefId);
      return;
    case "journal_add":
      requireRunPhase(scope, name);
      requireBoundBrief(scope, name, args.briefId);
      requireBoundRun(scope, name, args.runId);
      return;
    case "journal_search":
      requireRunPhase(scope, name);
      if (args.runId === undefined && args.briefId === undefined) {
        bindingMismatch("Tool journal_search must target the brief or run bound to this session. Run `runemark open` if the binding changed.");
      }
      if (args.runId !== undefined && (!scope.runId || args.runId !== scope.runId)) {
        requireBoundRun(scope, name, args.runId);
      }
      if (args.briefId !== undefined && (!scope.briefId || args.briefId !== scope.briefId)) {
        requireBoundBrief(scope, name, args.briefId);
      }
      return;
    case "brief_comment_list":
    case "brief_comment_create":
      requireBoundBrief(scope, name, args.briefId);
      return;
    case "brief_comment_add": {
      const sessionId = typeof args.sessionId === "string" ? args.sessionId : "";
      const session = sessionId ? getCommentSession(db, sessionId) : null;
      if (!scope.briefId || !session || session.briefId !== scope.briefId) {
        bindingMismatch(`Tool ${name} must target a comment session on the bound brief. Run \`runemark open\` if the binding changed.`);
      }
      return;
    }
    case "verify_update": {
      requireRunPhase(scope, name);
      const itemId = typeof args.itemId === "string" ? args.itemId : "";
      if (itemId) {
        const item = getVerifyItem(db, itemId);
        if (item && (!scope.briefId || item.briefId !== scope.briefId)) {
          bindingMismatch("Verify item is outside the brief bound to this session. Run `runemark open` if the binding changed.");
        }
      }
      return;
    }
    default:
      return;
  }
}
