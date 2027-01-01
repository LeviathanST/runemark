export type BindingPhase = "briefing" | "run";

export type BindingSource = "env" | "host_session";

export type BindingScope = {
  projectId: string;
  briefId: string | null;
  runId: string | null;
  phase: BindingPhase;
  source: BindingSource;
};

export const OPENCODE_SESSION_META_KEY = "ai.opencode/sessionID";

export const BINDING_HEADERS = {
  projectId: "x-runemark-project-id",
  briefId: "x-runemark-brief-id",
  runId: "x-runemark-run-id",
  phase: "x-runemark-phase",
  hostSession: "x-runemark-host-session",
} as const;

export const BINDING_MISSING_MESSAGE =
  "Runemark tool call has no session binding scope. Run `runemark open` to start or resume a bound session.";

export type EnvScopeResult = {
  scope: BindingScope | null;
  error: string | null;
};

function nonEmpty(value: string | undefined | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function parseEnvBindingScope(env: Record<string, string | undefined>): EnvScopeResult {
  const projectId = nonEmpty(env.RUNEMARK_PROJECT_ID);
  const briefId = nonEmpty(env.RUNEMARK_BRIEF_ID);
  const runId = nonEmpty(env.RUNEMARK_RUN_ID);
  const phaseValue = nonEmpty(env.RUNEMARK_PHASE)?.toLowerCase() ?? null;
  if (!projectId && !briefId && !runId && !phaseValue) return { scope: null, error: null };
  if (!projectId) {
    return {
      scope: null,
      error: "Incomplete Runemark binding scope: RUNEMARK_PROJECT_ID is required. Run `runemark open`.",
    };
  }
  const phase = (phaseValue ?? (runId ? "run" : "briefing")) as BindingPhase;
  if (phase !== "briefing" && phase !== "run") {
    return {
      scope: null,
      error: "Invalid Runemark binding scope: RUNEMARK_PHASE must be briefing or run. Run `runemark open`.",
    };
  }
  if (phase === "run" && !runId) {
    return {
      scope: null,
      error: "Incomplete Runemark binding scope: RUNEMARK_RUN_ID is required in run scope. Run `runemark open`.",
    };
  }
  if (phase === "briefing" && runId) {
    return {
      scope: null,
      error: "Invalid Runemark binding scope: RUNEMARK_RUN_ID is not allowed in briefing scope.",
    };
  }
  return {
    scope: { projectId, briefId, runId, phase, source: "env" },
    error: null,
  };
}

export function bindingHeadersForScope(
  scope: Pick<BindingScope, "projectId" | "briefId" | "runId" | "phase">,
): Record<string, string> {
  const headers: Record<string, string> = {
    [BINDING_HEADERS.projectId]: scope.projectId,
    [BINDING_HEADERS.phase]: scope.phase,
  };
  if (scope.briefId) headers[BINDING_HEADERS.briefId] = scope.briefId;
  if (scope.runId) headers[BINDING_HEADERS.runId] = scope.runId;
  return headers;
}

export function extractHostSessionId(params: unknown): string | null {
  if (!params || typeof params !== "object") return null;
  const meta = (params as { _meta?: unknown })._meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const value = (meta as Record<string, unknown>)[OPENCODE_SESSION_META_KEY];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
