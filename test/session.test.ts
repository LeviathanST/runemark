import { describe, expect, it } from "bun:test";
import { human } from "./helpers.ts";
import {
  attachSessionClaim,
  briefReviewState,
  findLiveSessionForBrief,
  isSessionLive,
  openOptionsForProject,
  releaseSession,
  reserveSession,
  touchSessionContext,
} from "../src/sessions.ts";
import { approveBrief, editBriefByHuman, startRun, submitBrief } from "../src/state/machine.ts";
import {
  attachSession,
  createBrief,
  createProject,
  getAgentSessionByKey,
  getBrief,
  updateAgentSession,
} from "../src/store/queries.ts";
import { openStore } from "../src/store/db.ts";
import { StateError } from "../src/state/errors.ts";
import type { Database } from "bun:sqlite";

function expectStateError(fn: () => unknown, code: string): void {
  try {
    fn();
    throw new Error("expected StateError");
  } catch (error) {
    expect(error).toBeInstanceOf(StateError);
    expect((error as StateError).code).toBe(code);
  }
}

function makeProject(db: Database) {
  return createProject(db, { remote: "github.com/test/sessions", rootCommit: "root-sessions" });
}

describe("agent session claims", () => {
  it("reserves, attaches, touches and rejects a busy brief until takeover", () => {
    const db = openStore();
    const project = makeProject(db);
    const brief = createBrief(db, {
      projectId: project.id,
      slug: "session-brief",
      task: "Task",
      why: "Check session",
    });
    const first = reserveSession(db, { hostRef: "opencode", projectId: project.id, briefId: brief.id });
    expect(first.session.sessionId).toBeNull();
    expect(findLiveSessionForBrief(db, brief.id)?.sessionKey).toBe(first.sessionKey);

    expectStateError(
      () => reserveSession(db, { hostRef: "opencode", projectId: project.id, briefId: brief.id }),
      "brief_busy",
    );

    const attached = attachSessionClaim(db, {
      key: first.sessionKey,
      sessionId: "ses_1",
      hostRef: "opencode",
    });
    expect(attached.sessionId).toBe("ses_1");
    expect(attachSessionClaim(db, { key: first.sessionKey, sessionId: "ses_1" }).sessionId).toBe("ses_1");
    expectStateError(
      () => attachSessionClaim(db, { key: first.sessionKey, sessionId: "ses_other" }),
      "session_invalid",
    );

    const context = touchSessionContext(db, { key: first.sessionKey, sessionId: "ses_1" });
    expect(context.brief?.id).toBe(brief.id);
    expectStateError(
      () => touchSessionContext(db, { key: first.sessionKey, sessionId: "ses_other" }),
      "session_invalid",
    );

    const takeover = reserveSession(db, {
      hostRef: "opencode",
      projectId: project.id,
      briefId: brief.id,
      takeover: true,
    });
    expect(takeover.sessionKey).not.toBe(first.sessionKey);
    expect(takeover.resume).toBeNull();
    expect(takeover.session.sessionId).toBeNull();
    expectStateError(
      () => attachSessionClaim(db, { key: first.sessionKey, sessionId: "ses_1" }),
      "session_expired",
    );
    expect(findLiveSessionForBrief(db, brief.id)?.sessionKey).toBe(takeover.sessionKey);
  });

  it("reuses a stored agent session row and returns a resume target", () => {
    const db = openStore();
    const project = makeProject(db);
    const brief = createBrief(db, {
      projectId: project.id,
      slug: "resume-brief",
      task: "Task",
      why: "Resume briefing",
    });
    const first = reserveSession(db, { hostRef: "opencode", projectId: project.id, briefId: brief.id });
    attachSessionClaim(db, { key: first.sessionKey, sessionId: "ses_old", hostRef: "opencode" });
    releaseSession(db, first.sessionKey);

    const resumed = reserveSession(db, { hostRef: "opencode", projectId: project.id, briefId: brief.id });
    expect(resumed.sessionKey).toBe(first.sessionKey);
    expect(resumed.resume).toEqual({ sessionId: "ses_old", hostRef: "opencode" });
    expect(resumed.session.sessionId).toBe("ses_old");
    expect(isSessionLive(resumed.session)).toBe(true);
    expect(
      attachSessionClaim(db, { key: resumed.sessionKey, sessionId: "ses_old", hostRef: "opencode" }).sessionId,
    ).toBe("ses_old");
  });

  it("falls back to the latest run session and creates a claim row when needed", () => {
    const db = openStore();
    const project = makeProject(db);
    const brief = createBrief(db, {
      projectId: project.id,
      slug: "run-resume-brief",
      task: "Task",
      why: "Resume run",
    });
    approveBrief(db, brief.id, human);
    const run = startRun(db, brief.id, human, { cwd: "/tmp" });
    attachSession(db, run.id, "ses_earlier", "opencode");
    attachSession(db, run.id, "ses_latest", "opencode");

    const resumed = reserveSession(db, {
      hostRef: "opencode",
      projectId: project.id,
      briefId: brief.id,
    });
    expect(resumed.resume).toEqual({ sessionId: "ses_latest", hostRef: "opencode" });
    expect(resumed.session.sessionId).toBe("ses_latest");
    expect(findLiveSessionForBrief(db, brief.id)?.sessionKey).toBe(resumed.sessionKey);
    expect(
      attachSessionClaim(db, { key: resumed.sessionKey, sessionId: "ses_latest", hostRef: "opencode" }).sessionId,
    ).toBe("ses_latest");
  });

  it("claims the draft created after a seed session starts", () => {
    const db = openStore();
    const project = makeProject(db);
    const reserved = reserveSession(db, { hostRef: "opencode", projectId: project.id, briefId: null });
    attachSessionClaim(db, { key: reserved.sessionKey, sessionId: "ses_seed" });
    expect(touchSessionContext(db, { key: reserved.sessionKey, sessionId: "ses_seed" }).brief).toBeNull();

    const draft = createBrief(db, {
      projectId: project.id,
      slug: "seed-draft",
      task: "Task",
      why: "Created after session",
    });
    const context = touchSessionContext(db, { key: reserved.sessionKey, sessionId: "ses_seed" });
    expect(context.brief?.id).toBe(draft.id);
    expect(getAgentSessionByKey(db, reserved.sessionKey)?.briefId).toBe(draft.id);
  });

  it("expires sessions by lease and releases them", () => {
    const db = openStore();
    const project = makeProject(db);
    const brief = createBrief(db, {
      projectId: project.id,
      slug: "lease-brief",
      task: "Task",
      why: "Check lease",
    });
    const reserved = reserveSession(db, { hostRef: "opencode", projectId: project.id, briefId: brief.id });
    const session = getAgentSessionByKey(db, reserved.sessionKey)!;
    expect(isSessionLive(session, 300_000)).toBe(true);
    expect(isSessionLive(session, 1, Date.parse(session.lastSeenAt) + 10)).toBe(false);

    updateAgentSession(db, reserved.sessionKey, { lastSeenAt: "1970-01-01T00:00:00.000Z" });
    expect(findLiveSessionForBrief(db, brief.id)).toBeNull();
    const next = reserveSession(db, { hostRef: "opencode", projectId: project.id, briefId: brief.id });
    releaseSession(db, next.sessionKey);
    expect(findLiveSessionForBrief(db, brief.id)).toBeNull();
  });

  it("lists open options ordered by active, ready, draft changed, submitted, new", () => {
    const db = openStore();
    const project = makeProject(db);
    const newDraft = createBrief(db, { projectId: project.id, slug: "new", task: "New", why: "New" });
    const submitted = createBrief(db, { projectId: project.id, slug: "submitted", task: "S", why: "S" });
    submitBrief(db, submitted.id, { kind: "agent", id: "a" });
    const changed = createBrief(db, { projectId: project.id, slug: "changed", task: "C", why: "C" });
    submitBrief(db, changed.id, { kind: "agent", id: "a" });
    editBriefByHuman(db, changed.id, { task: "C2" }, "scope", human);
    const ready = createBrief(db, { projectId: project.id, slug: "ready", task: "R", why: "R" });
    approveBrief(db, ready.id, human);
    const active = createBrief(db, { projectId: project.id, slug: "active", task: "A", why: "A" });
    approveBrief(db, active.id, human);
    startRun(db, active.id, human, { cwd: "/tmp" });
    reserveSession(db, { hostRef: "opencode", projectId: project.id, briefId: changed.id });

    const options = openOptionsForProject(db, project.id)!;
    expect(options.briefs.map((item) => item.slug)).toEqual([
      "active",
      "ready",
      "changed",
      "submitted",
      "new",
    ]);
    expect(briefReviewState(getBrief(db, newDraft.id)!)).toBe("new");
    expect(options.briefs.find((item) => item.slug === "changed")?.reviewState).toBe("changed");
    expect(options.briefs.find((item) => item.slug === "submitted")?.reviewState).toBe("submitted");
    expect(options.briefs.find((item) => item.slug === "active")?.activeRun?.attempt).toBe(1);
    expect(options.briefs.find((item) => item.slug === "changed")?.claim?.live).toBe(true);
  });
});
