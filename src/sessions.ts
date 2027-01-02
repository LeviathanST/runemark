import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import {
  createAgentSession,
  expireAgentSessionsForBrief,
  findAgentSessionByHostSession,
  getActiveRun,
  getAgentSessionByKey,
  getBrief,
  getProject,
  getRun,
  listAgentSessionsForBrief,
  listBriefs,
  listRunsByBrief,
  listSessionsByRun,
  nowIso,
  updateAgentSession,
} from "./store/queries.ts";
import { StateError } from "./state/errors.ts";
import { attachSessionToRun } from "./state/machine.ts";
import type { AgentSession, Brief, BriefReviewState, Run } from "./types.ts";

export function sessionLeaseMs(): number {
  const seconds = Number(process.env.RUNEMARK_SESSION_LEASE_SECONDS ?? 300);
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : 300) * 1000;
}

export function isSessionLive(session: AgentSession, ttlMs = sessionLeaseMs(), nowMs = Date.now()): boolean {
  return Date.parse(session.lastSeenAt) >= nowMs - ttlMs;
}

export function briefReviewState(brief: Pick<Brief, "status" | "submittedAt" | "updatedAt">): BriefReviewState | null {
  if (brief.status !== "draft") return null;
  if (!brief.submittedAt) return "new";
  return brief.updatedAt > brief.submittedAt ? "changed" : "submitted";
}

export type ResumeTarget = {
  sessionId: string;
  hostRef: string;
};

function normalizeHostRef(value: string | null | undefined): string {
  return value?.trim() || "opencode";
}

export function resumeTargetForBrief(db: Database, briefId: string): ResumeTarget | null {
  const brief = getBrief(db, briefId);
  if (!brief) return null;
  const candidates: { sessionId: string; hostRef: string; attachedAt: string; order: number }[] = [];

  for (const session of listAgentSessionsForBrief(db, briefId)) {
    const sessionId = session.sessionId?.trim();
    if (!sessionId) continue;
    candidates.push({
      sessionId,
      hostRef: normalizeHostRef(session.hostRef),
      attachedAt: session.attachedAt,
      order: 0,
    });
  }

  for (const run of listRunsByBrief(db, briefId)) {
    for (const session of listSessionsByRun(db, run.id)) {
      const sessionId = session.opencodeSessionId.trim();
      if (!sessionId) continue;
      candidates.push({
        sessionId,
        hostRef: normalizeHostRef(session.hostRef || run.host),
        attachedAt: session.attachedAt,
        order: 1,
      });
    }
  }

  if (!candidates.length) return null;
  candidates.sort(
    (a, b) => b.attachedAt.localeCompare(a.attachedAt) || b.order - a.order,
  );
  return { sessionId: candidates[0].sessionId, hostRef: candidates[0].hostRef };
}

export function findLiveSessionForBrief(
  db: Database,
  briefId: string,
  ttlMs = sessionLeaseMs(),
  excludeKey?: string,
): AgentSession | null {
  const sessions = listAgentSessionsForBrief(db, briefId)
    .filter((session) => session.sessionKey !== excludeKey && isSessionLive(session, ttlMs))
    .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  return sessions[0] ?? null;
}

export function reserveSession(
  db: Database,
  input: { hostRef: string; projectId: string; briefId?: string | null; takeover?: boolean },
): { sessionKey: string; session: AgentSession; resume: ResumeTarget | null } {
  const project = getProject(db, input.projectId);
  if (!project) throw new StateError("project_not_found", "needs_user", `project ${input.projectId} not found`);
  const briefId = input.briefId ?? null;
  let live: AgentSession | null = null;
  if (briefId) {
    const brief = getBrief(db, briefId);
    if (!brief) throw new StateError("brief_not_found", "needs_user", `brief ${briefId} not found`);
    if (brief.projectId !== project.id) {
      throw new StateError("brief_project_mismatch", "needs_user", "Brief does not belong to this project");
    }
    live = findLiveSessionForBrief(db, briefId);
    if (live && !input.takeover) {
      throw new StateError(
        "brief_busy",
        "needs_user",
        `Brief ${brief.slug} is held by another live session (${live.sessionId ?? "pending attach"}); pass --takeover to replace it`,
      );
    }
    if (live && input.takeover) expireAgentSessionsForBrief(db, briefId);
  }

  const resume = briefId && !live ? resumeTargetForBrief(db, briefId) : null;
  if (resume) {
    const at = nowIso();
    const existing = findAgentSessionByHostSession(db, resume.hostRef, resume.sessionId);
    if (existing) {
      const updated = updateAgentSession(db, existing.sessionKey, {
        projectId: project.id,
        briefId,
        attachedAt: at,
        lastSeenAt: at,
      });
      if (updated) return { sessionKey: updated.sessionKey, session: updated, resume };
    }
    const sessionKey = randomUUID();
    const session = createAgentSession(db, {
      sessionKey,
      sessionId: resume.sessionId,
      hostRef: resume.hostRef,
      projectId: project.id,
      briefId,
      attachedAt: at,
    });
    return { sessionKey, session, resume };
  }

  const sessionKey = randomUUID();
  const session = createAgentSession(db, {
    sessionKey,
    hostRef: input.hostRef,
    projectId: project.id,
    briefId,
  });
  return { sessionKey, session, resume: null };
}

export function attachSessionClaim(
  db: Database,
  input: { key: string; sessionId: string; hostRef?: string },
): AgentSession {
  const session = verifySessionCapability(db, input);
  const updated = updateAgentSession(db, input.key, {
    sessionId: input.sessionId,
    hostRef: input.hostRef?.trim() ? input.hostRef : session.hostRef,
    lastSeenAt: new Date().toISOString(),
  });
  if (!updated) throw new StateError("session_invalid", "needs_user", "Unknown session key");
  return updated;
}

export function verifySessionCapability(
  db: Database,
  input: { key: string; sessionId: string },
): AgentSession {
  const session = getAgentSessionByKey(db, input.key);
  if (!session) throw new StateError("session_invalid", "needs_user", "Unknown session key");
  if (!isSessionLive(session)) {
    throw new StateError("session_expired", "needs_user", "Session key has expired; run runemark open again");
  }
  if (!input.sessionId.trim()) {
    throw new StateError("session_invalid", "needs_user", "Missing host session id");
  }
  if (session.sessionId && session.sessionId !== input.sessionId) {
    throw new StateError("session_invalid", "needs_user", "Session id does not match session key");
  }
  return session;
}

export function attachRunWithSessionCapability(
  db: Database,
  input: { key: string; sessionId: string; runId: string; hostRef?: string },
): { attached: boolean; resumed: boolean; run: Run } {
  const session = verifySessionCapability(db, input);
  if (!session.sessionId) {
    throw new StateError(
      "session_invalid",
      "needs_user",
      "Session key is not attached to a host session; run runemark session attach first",
    );
  }
  if (!session.briefId) {
    throw new StateError("binding_mismatch", "needs_user", "Session is not bound to a brief");
  }
  const run = getRun(db, input.runId);
  if (!run || run.briefId !== session.briefId) {
    throw new StateError("binding_mismatch", "needs_user", "Run is not part of this session's bound brief");
  }
  updateAgentSession(db, input.key, { lastSeenAt: new Date().toISOString() });
  return attachSessionToRun(db, input.runId, input.sessionId, input.hostRef?.trim() ? input.hostRef : session.hostRef);
}

export function releaseSession(db: Database, key: string): void {
  const session = getAgentSessionByKey(db, key);
  if (!session) return;
  updateAgentSession(db, key, { lastSeenAt: "1970-01-01T00:00:00.000Z" });
}

export function claimDraftBriefForSession(db: Database, key: string, ttlMs = sessionLeaseMs()): AgentSession | null {
  const session = getAgentSessionByKey(db, key);
  if (!session) return null;
  if (session.briefId) return session;
  const candidates = listBriefs(db, session.projectId).filter(
    (brief) =>
      brief.status === "draft" &&
      brief.createdAt >= session.attachedAt &&
      !findLiveSessionForBrief(db, brief.id, ttlMs, session.sessionKey),
  );
  const chosen = candidates[0];
  if (!chosen) return session;
  return updateAgentSession(db, key, { briefId: chosen.id });
}

export function touchSessionContext(
  db: Database,
  input: { key: string; sessionId: string; runId?: string },
): { session: AgentSession; brief: Brief | null; run: Run | null } {
  let session = getAgentSessionByKey(db, input.key);
  if (!session) throw new StateError("session_invalid", "needs_user", "Unknown session key");
  if (!isSessionLive(session)) {
    throw new StateError("session_expired", "needs_user", "Session key has expired; run runemark open again");
  }
  if (session.sessionId && session.sessionId !== input.sessionId) {
    throw new StateError("session_invalid", "needs_user", "Session id does not match session key");
  }
  updateAgentSession(db, input.key, {
    sessionId: input.sessionId,
    lastSeenAt: new Date().toISOString(),
  });
  session = claimDraftBriefForSession(db, input.key) ?? getAgentSessionByKey(db, input.key)!;
  if (!session.sessionId) {
    updateAgentSession(db, input.key, { sessionId: input.sessionId });
    session = getAgentSessionByKey(db, input.key)!;
  }
  const brief = session.briefId ? getBrief(db, session.briefId) : null;
  let run: Run | null = null;
  if (input.runId) {
    run = getRun(db, input.runId);
    if (!run || !session.briefId || run.briefId !== session.briefId) {
      throw new StateError("binding_mismatch", "needs_user", "Run is not part of this session's bound brief");
    }
  }
  return { session, brief, run };
}

export type OpenOptionBrief = {
  id: string;
  slug: string;
  status: Brief["status"];
  reviewState: BriefReviewState | null;
  activeRun: { id: string; attempt: number } | null;
  claim: { live: boolean; sessionId: string | null; hostRef: string; lastSeenAt: string } | null;
  resume: ResumeTarget | null;
};

function optionRank(brief: Brief, activeRun: Run | null): number {
  if (activeRun) return 0;
  if (brief.status === "ready") return 1;
  const review = briefReviewState(brief);
  if (review === "changed") return 2;
  if (review === "submitted") return 3;
  return 4;
}

export function openOptionsForProject(
  db: Database,
  projectId: string,
): { project: { id: string; name: string }; briefs: OpenOptionBrief[] } | null {
  const project = getProject(db, projectId);
  if (!project) return null;
  const ttlMs = sessionLeaseMs();
  const rows = listBriefs(db, projectId)
    .filter((brief) => brief.status !== "dropped" && brief.status !== "done")
    .map((brief) => {
      const activeRun = getActiveRun(db, brief.id);
      const live = findLiveSessionForBrief(db, brief.id, ttlMs);
      return {
        brief,
        activeRun,
        option: {
          id: brief.id,
          slug: brief.slug,
          status: brief.status,
          reviewState: briefReviewState(brief),
          activeRun: activeRun ? { id: activeRun.id, attempt: activeRun.attempt } : null,
          claim: live
            ? {
                live: true,
                sessionId: live.sessionId,
                hostRef: live.hostRef,
                lastSeenAt: live.lastSeenAt,
              }
            : null,
          resume: resumeTargetForBrief(db, brief.id),
        } satisfies OpenOptionBrief,
      };
    });
  rows.sort((a, b) => {
    const rank = optionRank(a.brief, a.activeRun) - optionRank(b.brief, b.activeRun);
    if (rank !== 0) return rank;
    return b.brief.updatedAt.localeCompare(a.brief.updatedAt);
  });
  return { project: { id: project.id, name: project.name }, briefs: rows.map((row) => row.option) };
}
