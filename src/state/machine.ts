import type { Database } from "bun:sqlite";
import {
  addCommentMention,
  addJournal,
  addProjectEvent,
  attachSession,
  confirmAlias,
  countAgentJournal,
  createBriefCommentRow,
  createCommentSession as insertCommentSession,
  createCommentSessionEvent,
  createProject,
  createRun,
  createVerifyItem,
  findProjectByRemote,
  findProjectByRootCommit,
  getActiveRun,
  getBrief,
  getBriefComment,
  getCommentSession,
  getRun,
  getVerifyItem,
  latestVerifyActor,
  listCommentSessionsByBrief,
  listCommentsBySession,
  listCommentSessionEvents,
  listRunsByBrief,
  listVerifyByBrief,
  markBriefSubmitted,
  nextAttempt,
  nowIso,
  purgeBrief,
  recordAnchors,
  removeVerifyItem,
  touchBrief,
  touchCommentSession,
  updateBriefFields,
  updateCommentSessionStatus,
  updateRun,
  updateVerifyItem,
} from "../store/queries.ts";
import { StateError, WrapError, type Issue } from "./errors.ts";
import type {
  Actor,
  Brief,
  BriefComment,
  CommentField,
  CommentListStatus,
  CommentMention,
  CommentSession,
  CommentSessionView,
  GitInfo,
  Project,
  QuoteSource,
  Run,
  VerifyGroup,
  VerifyItem,
  VerifyState,
} from "../types.ts";

const COMMENT_FIELDS: CommentField[] = ["task", "why", "context", "out", "open"];
const COMMENT_LIST_STATUSES: CommentListStatus[] = ["unread", "read", "all"];

const HUMAN_ONLY = "human_only";
const BRIEF_NOT_FOUND = "brief_not_found";
const RUN_NOT_FOUND = "run_not_found";
const RUN_CLOSED = "run_closed";
const RUN_ACTIVE = "run_active";
const BRIEF_NOT_READY = "brief_not_ready";
const REASON_REQUIRED = "reason_required";
const INVALID_TRANSITION = "invalid_transition";

const now = nowIso;

function requireHuman(actor: Actor): void {
  if (actor.kind !== "human") {
    throw new StateError(HUMAN_ONLY, "needs_user", "This action requires the human panel");
  }
}

function requireBrief(db: Database, briefId: string): Brief {
  const brief = getBrief(db, briefId);
  if (!brief) throw new StateError(BRIEF_NOT_FOUND, "needs_user", `brief ${briefId} not found`);
  return brief;
}

function requireEditableBrief(brief: Brief): void {
  if (brief.status === "dropped") {
    throw new StateError("brief_dropped", "needs_user", "A dropped brief cannot be edited");
  }
  if (brief.status === "done") {
    throw new StateError("brief_done", "needs_user", "A done brief cannot be edited");
  }
}

function requireRun(db: Database, runId: string): Run {
  const run = getRun(db, runId);
  if (!run) throw new StateError(RUN_NOT_FOUND, "needs_user", `run ${runId} not found`);
  return run;
}

function requireOpenRun(db: Database, runId: string): Run {
  const run = requireRun(db, runId);
  if (run.wrappedAt) throw new StateError(RUN_CLOSED, "needs_user", `run ${runId} is already closed`);
  return run;
}

function snapshotBrief(db: Database, brief: Brief): string {
  return JSON.stringify({
    task: brief.task,
    why: brief.why,
    context: brief.context,
    out: brief.out,
    open: brief.open,
    verify: listVerifyByBrief(db, brief.id).map((item) => ({
      code: item.code,
      group: item.group,
      text: item.text,
    })),
  });
}

export function approveBrief(db: Database, briefId: string, actor: Actor): Brief {
  requireHuman(actor);
  const brief = requireBrief(db, briefId);
  if (brief.status !== "draft") {
    throw new StateError("brief_not_draft", "needs_user", "Only a draft brief can be approved");
  }
  const ready = updateBriefFields(db, briefId, {
    status: "ready",
    readyAt: now(),
    submittedAt: brief.submittedAt ?? now(),
  });
  addJournal(db, {
    briefId,
    type: "gate_approved",
    origin: "human",
    decision: "brief approved",
  });
  return ready;
}

export function submitBrief(db: Database, briefId: string, actor: Actor): Brief {
  if (actor.kind !== "agent") {
    throw new StateError("agent_only", "needs_user", "Only the agent can submit a brief");
  }
  const brief = requireBrief(db, briefId);
  requireEditableBrief(brief);
  if (brief.status !== "draft") {
    throw new StateError("brief_not_draft", "needs_user", "Only a draft brief can be submitted");
  }
  return markBriefSubmitted(db, briefId);
}

export function dropBrief(db: Database, briefId: string, actor: Actor): Brief {
  requireHuman(actor);
  const brief = requireBrief(db, briefId);
  if (brief.status === "done") {
    throw new StateError("brief_done", "needs_user", "A done brief cannot be dropped");
  }
  const dropped = updateBriefFields(db, briefId, { status: "dropped" });
  addJournal(db, { briefId, type: "brief_changed", origin: "human", decision: "brief dropped" });
  return dropped;
}

export function markBriefDone(db: Database, briefId: string, actor: Actor): Brief {
  requireHuman(actor);
  const brief = requireBrief(db, briefId);
  if (brief.status !== "ready") {
    throw new StateError(BRIEF_NOT_READY, "needs_user", "Only a ready brief can be marked done");
  }
  const runs = listRunsByBrief(db, briefId);
  if (runs.length === 0 || runs.some((run) => run.outcome !== "wrapped")) {
    throw new StateError(
      "brief_runs_not_wrapped",
      "needs_user",
      "Marking a brief done requires at least one run and every run outcome wrapped",
    );
  }
  const done = updateBriefFields(db, briefId, { status: "done" });
  addJournal(db, { briefId, type: "brief_changed", origin: "human", decision: "brief marked done" });
  return done;
}

export function updateBrief(
  db: Database,
  briefId: string,
  patch: Partial<Pick<Brief, "slug" | "task" | "why" | "context" | "out" | "open">>,
  actor: Actor,
  reason?: string,
): Brief {
  const brief = requireBrief(db, briefId);
  requireEditableBrief(brief);

  if (brief.status === "draft") {
    return updateBriefFields(db, briefId, patch);
  }

  const active = getActiveRun(db, briefId);
  if (!active) {
    return updateBriefFields(db, briefId, { ...patch, status: "draft", readyAt: null });
  }

  if (!reason?.trim()) {
    throw new StateError(REASON_REQUIRED, "needs_user", "Editing a brief with an active run requires a reason");
  }

  const updated = updateBriefFields(db, briefId, patch);
  addJournal(db, {
    briefId,
    runId: active.id,
    type: "brief_changed",
    origin: actor.kind,
    decision: reason,
    evidence: JSON.stringify({ fields: Object.keys(patch) }),
  });
  return updated;
}

const BRIEF_EDIT_FIELDS = ["slug", "task", "why", "context", "out", "open"] as const;

function requireReason(reason: string | undefined, message: string): string {
  const trimmed = reason?.trim() ?? "";
  if (!trimmed) throw new StateError(REASON_REQUIRED, "needs_user", message);
  return trimmed;
}

function applyBriefChangeStatus(db: Database, brief: Brief, active: Run | null): void {
  if (brief.status === "ready" && !active) {
    updateBriefFields(db, brief.id, { status: "draft", readyAt: null });
  }
}

export function editBriefByHuman(
  db: Database,
  briefId: string,
  patch: Partial<Pick<Brief, "slug" | "task" | "why" | "context" | "out" | "open">>,
  reason: string | undefined,
  actor: Actor,
): Brief {
  requireHuman(actor);
  const reasonText = requireReason(reason, "Editing a brief requires a reason");
  const brief = requireBrief(db, briefId);
  requireEditableBrief(brief);

  const changes: Partial<Pick<Brief, "slug" | "task" | "why" | "context" | "out" | "open">> = {};
  const fields: string[] = [];
  for (const field of BRIEF_EDIT_FIELDS) {
    const value = patch[field];
    if (value === undefined) continue;
    if (value !== brief[field]) {
      changes[field] = value;
      fields.push(field);
    }
  }
  if (!fields.length) return brief;

  const active = getActiveRun(db, briefId);
  updateBriefFields(db, briefId, changes);
  applyBriefChangeStatus(db, brief, active);
  addJournal(db, {
    briefId,
    runId: active?.id ?? null,
    type: "brief_changed",
    origin: "human",
    decision: reasonText,
    evidence: JSON.stringify({ fields }),
  });
  return getBrief(db, briefId)!;
}

export function addVerifyItem(
  db: Database,
  briefId: string,
  input: { code: string; group: VerifyGroup; text: string },
  reason: string | undefined,
  actor: Actor,
): VerifyItem {
  requireHuman(actor);
  const reasonText = requireReason(reason, "Adding a verify item requires a reason");
  const brief = requireBrief(db, briefId);
  requireEditableBrief(brief);
  const code = input.code.trim();
  const text = input.text.trim();
  if (!code) throw new StateError("verify_code_required", "needs_user", "Verify code is required");
  if (!text) throw new StateError("verify_text_required", "needs_user", "Verify text is required");
  if (input.group !== "agent" && input.group !== "human") {
    throw new StateError("invalid_group", "needs_user", "group must be agent or human");
  }
  if (listVerifyByBrief(db, briefId).some((item) => item.code === code)) {
    throw new StateError("verify_code_duplicate", "needs_user", `Verify code ${code} already exists in this brief`);
  }

  const active = getActiveRun(db, briefId);
  const item = createVerifyItem(db, { briefId, code, group: input.group, text });
  applyBriefChangeStatus(db, brief, active);
  if (brief.status === "draft") touchBrief(db, brief.id);
  addJournal(db, {
    briefId,
    runId: active?.id ?? null,
    type: "brief_changed",
    origin: "human",
    decision: reasonText,
    evidence: JSON.stringify({ action: "verify_added", itemId: item.id, code, group: input.group }),
  });
  return item;
}

export function editVerifyDefinition(
  db: Database,
  itemId: string,
  patch: { text?: string; group?: VerifyGroup },
  reason: string | undefined,
  actor: Actor,
): VerifyItem {
  requireHuman(actor);
  const reasonText = requireReason(reason, "Editing a verify item requires a reason");
  const item = getVerifyItem(db, itemId);
  if (!item) throw new StateError("verify_not_found", "needs_user", `verify item ${itemId} not found`);
  const brief = requireBrief(db, item.briefId);
  requireEditableBrief(brief);
  if (patch.text === undefined && patch.group === undefined) {
    throw new StateError("verify_patch_empty", "needs_user", "Provide text or group");
  }

  const changes: Partial<Pick<VerifyItem, "text" | "group">> = {};
  const fields: string[] = [];
  if (patch.text !== undefined) {
    const text = patch.text.trim();
    if (!text) throw new StateError("verify_text_required", "needs_user", "Verify text is required");
    if (text !== item.text) {
      changes.text = text;
      fields.push("text");
    }
  }
  if (patch.group !== undefined) {
    if (patch.group !== "agent" && patch.group !== "human") {
      throw new StateError("invalid_group", "needs_user", "group must be agent or human");
    }
    if (patch.group !== item.group) {
      if (patch.group === "agent" && item.state === "chờ-human") {
        throw new StateError("invalid_group_state", "needs_user", "chờ-human is only valid for human group");
      }
      changes.group = patch.group;
      fields.push("group");
    }
  }
  if (!fields.length) return item;

  const active = getActiveRun(db, brief.id);
  updateVerifyItem(db, itemId, { ...changes, lockedAt: null });
  applyBriefChangeStatus(db, brief, active);
  if (brief.status === "draft") touchBrief(db, brief.id);
  addJournal(db, {
    briefId: brief.id,
    runId: active?.id ?? null,
    type: "brief_changed",
    origin: "human",
    decision: reasonText,
    evidence: JSON.stringify({ action: "verify_edited", itemId, fields }),
  });
  return getVerifyItem(db, itemId)!;
}

export function deleteVerifyItem(
  db: Database,
  itemId: string,
  reason: string | undefined,
  actor: Actor,
): void {
  requireHuman(actor);
  const reasonText = requireReason(reason, "Deleting a verify item requires a reason");
  const item = getVerifyItem(db, itemId);
  if (!item) throw new StateError("verify_not_found", "needs_user", `verify item ${itemId} not found`);
  const brief = requireBrief(db, item.briefId);
  requireEditableBrief(brief);
  const active = getActiveRun(db, brief.id);
  removeVerifyItem(db, itemId);
  applyBriefChangeStatus(db, brief, active);
  if (brief.status === "draft") touchBrief(db, brief.id);
  addJournal(db, {
    briefId: brief.id,
    runId: active?.id ?? null,
    type: "brief_changed",
    origin: "human",
    decision: reasonText,
    evidence: JSON.stringify({ action: "verify_deleted", itemId, code: item.code }),
  });
}

export function startRun(
  db: Database,
  briefId: string,
  actor: Actor,
  meta: { cwd?: string; branch?: string; host?: string; machineId?: string | null } = {},
): Run {
  if (actor.kind !== "human") {
    throw new StateError(
      HUMAN_ONLY,
      "needs_user",
      `Runs are opened by the human: run \`runemark open --brief ${briefId}\``,
    );
  }
  const brief = requireBrief(db, briefId);
  if (brief.status !== "ready") {
    throw new StateError(BRIEF_NOT_READY, "needs_user", "Only a ready brief can open a run");
  }
  if (getActiveRun(db, briefId)) {
    throw new StateError(RUN_ACTIVE, "needs_user", "This brief already has an unwrapped run");
  }

  const run = createRun(db, {
    briefId,
    attempt: nextAttempt(db, briefId),
    briefSnapshot: snapshotBrief(db, brief),
    cwd: meta.cwd,
    branch: meta.branch,
    host: meta.host,
    machineId: meta.machineId,
  });
  addJournal(db, {
    briefId,
    runId: run.id,
    type: "run_started",
    origin: actor.kind,
    decision: `attempt ${run.attempt}`,
  });
  return run;
}

export function attachSessionToRun(
  db: Database,
  runId: string,
  sessionId: string,
  hostRef = "",
): { attached: boolean; resumed: boolean; run: Run } {
  const run = requireOpenRun(db, runId);
  const result = attachSession(db, runId, sessionId, hostRef);
  addJournal(db, {
    briefId: run.briefId,
    runId,
    type: result.attached ? "session_attached" : "session_resumed",
    origin: "agent",
    evidence: JSON.stringify({ sessionId, hostRef }),
  });
  return { ...result, run };
}

export function addAgentJournal(
  db: Database,
  input: {
    briefId: string;
    runId: string;
    type: "decision" | "correction" | "constraint" | "dead_end";
    refs: string[];
    decision: string;
    why: string;
    rejected?: string;
    evidence?: string;
  },
  actor: Actor,
) {
  if (actor.kind !== "agent") {
    throw new StateError("agent_only", "needs_user", "Only the agent can write journal entries");
  }
  const run = requireOpenRun(db, input.runId);
  if (run.briefId !== input.briefId) {
    throw new StateError("run_brief_mismatch", "needs_user", "Run does not belong to this brief");
  }
  const entry = addJournal(db, { ...input, origin: actor.kind });
  recordAnchors(db, entry.id, input.refs, run.cwd || process.cwd());
  return entry;
}

const AGENT_TRANSITIONS: Record<VerifyState, VerifyState[]> = {
  "chưa-làm": ["đạt", "chưa-đạt", "chưa-kiểm"],
  "chờ-human": [],
  "chưa-đạt": ["đạt", "chưa-kiểm"],
  "đạt": ["chưa-đạt"],
  "chưa-kiểm": ["chưa-làm"],
};

const HUMAN_RESULT_STATES: VerifyState[] = ["đạt", "chưa-đạt", "chưa-kiểm"];

const HUMAN_GROUP_AGENT_TRANSITIONS: Record<VerifyState, VerifyState[]> = {
  "chưa-làm": ["chờ-human", "chưa-đạt"],
  "chờ-human": ["chưa-đạt"],
  "chưa-đạt": ["chờ-human"],
  "đạt": [],
  "chưa-kiểm": [],
};

export function transitionVerify(
  db: Database,
  itemId: string,
  to: VerifyState,
  payload: { evidence?: string; reason?: string } = {},
  actor: Actor,
): VerifyItem {
  const item = getVerifyItem(db, itemId);
  if (!item) throw new StateError("verify_not_found", "needs_user", `verify item ${itemId} not found`);
  if (item.lockedAt && actor.kind === "agent") {
    throw new StateError("verify_locked", "needs_user", `Verify item ${item.code} is locked; ask the human to unlock it`, item.id);
  }

  const run = getActiveRun(db, item.briefId);
  if (!run) throw new StateError(RUN_CLOSED, "needs_user", "No open run for this verify item");

  if (item.group === "human" && actor.kind === "agent" && (to === "đạt" || to === "chưa-kiểm")) {
    throw new StateError("verify_human_requires_human", "needs_user", "Human verify items can only be closed by the human");
  }

  const allowed =
    item.group === "human" && actor.kind === "agent"
      ? HUMAN_GROUP_AGENT_TRANSITIONS[item.state]
      : actor.kind === "agent"
        ? AGENT_TRANSITIONS[item.state]
        : HUMAN_RESULT_STATES;
  if (!allowed.includes(to)) {
    throw new StateError(INVALID_TRANSITION, "needs_user", `${item.state} cannot move to ${to}`);
  }

  if (to === "chưa-kiểm" && !payload.reason?.trim()) {
    throw new StateError(REASON_REQUIRED, "needs_user", "chưa-kiểm requires a reason");
  }
  if (to === "chưa-đạt" && !payload.reason?.trim()) {
    throw new StateError(REASON_REQUIRED, "needs_user", "chưa-đạt requires a reason");
  }
  if (to === "chưa-đạt" && !payload.evidence?.trim()) {
    throw new StateError("evidence_required", "needs_user", "chưa-đạt requires the failing output");
  }
  if (to === "đạt" && !payload.evidence?.trim()) {
    throw new StateError("evidence_required", "self_fixable", "đạt requires evidence", item.id);
  }

  const updated = updateVerifyItem(db, itemId, {
    state: to,
    evidence: payload.evidence,
    reason: payload.reason,
    lockedAt: actor.kind === "human" ? null : undefined,
  });

  addJournal(db, {
    briefId: item.briefId,
    runId: run.id,
    type: "verify_changed",
    origin: actor.kind,
    why: payload.reason?.trim() ?? "",
    evidence: JSON.stringify({ itemId, to }),
  });
  return updated;
}

export function wrapIssuesForRun(
  db: Database,
  runId: string,
  options: { declareEmpty?: boolean } = {},
): Issue[] {
  const run = requireRun(db, runId);
  const agentJournalCount = countAgentJournal(db, runId);
  const items = listVerifyByBrief(db, run.briefId);
  const issues: Issue[] = [];

  for (const item of items) {
    if (item.lockedAt && item.group === "agent") {
      issues.push({
        code: "verify_locked",
        kind: "needs_user",
        message: `${item.code} is locked until the human unlocks it`,
        itemId: item.id,
      });
      continue;
    }
    if (item.state === "chưa-làm") {
      issues.push({
        code: "verify_unfinished",
        kind: "needs_user",
        message: `${item.code} is still chưa-làm`,
        itemId: item.id,
      });
      continue;
    }
    if (item.state === "chờ-human") {
      issues.push({
        code: "verify_waiting_human",
        kind: "needs_user",
        message: `${item.code} is waiting for the human verdict in the panel`,
        itemId: item.id,
      });
      continue;
    }
    if (item.state === "đạt" && !item.evidence.trim()) {
      issues.push({
        code: "verify_evidence_missing",
        kind: "self_fixable",
        message: `${item.code} is đạt without evidence`,
        itemId: item.id,
      });
    }
    if ((item.state === "chưa-đạt" || item.state === "chưa-kiểm") && !item.reason.trim()) {
      issues.push({
        code: "verify_reason_missing",
        kind: "needs_user",
        message: `${item.code} is ${item.state} without a reason`,
        itemId: item.id,
      });
    }
    if (item.group === "human" && item.state !== "chưa-làm") {
      if (latestVerifyActor(db, item.id) !== "human") {
        issues.push({
          code: "verify_human_unconfirmed",
          kind: "needs_user",
          message: `${item.code} needs the human to choose a verdict in the panel`,
          itemId: item.id,
        });
      }
    }
  }

  if (agentJournalCount === 0 && !options.declareEmpty) {
    issues.push({
      code: "journal_empty",
      kind: "needs_user",
      message: "No agent journal entry in this run; confirm no decision was worth recording",
    });
  }
  return issues;
}

export function wrapRun(
  db: Database,
  runId: string,
  actor: Actor,
  options: { declareEmpty?: boolean } = {},
): Run {
  if (options.declareEmpty && actor.kind !== "human") {
    throw new StateError(HUMAN_ONLY, "needs_user", "Only the human can declare an empty run");
  }
  const run = requireOpenRun(db, runId);
  const agentJournalCount = countAgentJournal(db, runId);
  if (options.declareEmpty && agentJournalCount > 0) {
    throw new StateError(
      "journal_not_empty",
      "needs_user",
      "declareEmpty is only allowed when the run has no agent journal entry",
    );
  }
  const issues = wrapIssuesForRun(db, runId, options);

  if (issues.length) {
    const items = listVerifyByBrief(db, run.briefId);
    const locked = new Set<string>();
    for (const issue of issues) {
      if (issue.kind !== "needs_user" || !issue.itemId || locked.has(issue.itemId)) continue;
      const item = items.find((entry) => entry.id === issue.itemId);
      if (!item || item.group === "human" || item.lockedAt) continue;
      updateVerifyItem(db, issue.itemId, { lockedAt: now() });
      locked.add(issue.itemId);
    }
    addJournal(db, {
      briefId: run.briefId,
      runId,
      type: "wrap_rejected",
      origin: "agent",
      evidence: JSON.stringify(issues),
    });
    throw new WrapError(issues);
  }

  if (options.declareEmpty) {
    addJournal(db, {
      briefId: run.briefId,
      runId,
      type: "wrap_declared_empty",
      origin: "human",
      decision: "no decision worth recording",
    });
  }

  const items = listVerifyByBrief(db, run.briefId);
  const verifyStates = JSON.stringify(
    items.map((item) => ({ id: item.id, code: item.code, state: item.state, reason: item.reason })),
  );
  const wrapped = updateRun(db, runId, {
    verifyStates,
    wrappedAt: now(),
    outcome: "wrapped",
  });
  addJournal(db, { briefId: run.briefId, runId, type: "run_wrapped", origin: actor.kind });
  return wrapped;
}

export function unlockVerifyItem(
  db: Database,
  itemId: string,
  reason: string,
  actor: Actor,
): VerifyItem {
  requireHuman(actor);
  if (!reason.trim()) {
    throw new StateError(REASON_REQUIRED, "needs_user", "Unlocking a verify item requires a reason");
  }
  const item = getVerifyItem(db, itemId);
  if (!item) throw new StateError("verify_not_found", "needs_user", `verify item ${itemId} not found`);
  requireEditableBrief(requireBrief(db, item.briefId));
  if (!item.lockedAt) {
    throw new StateError("verify_not_locked", "needs_user", `verify item ${itemId} is not locked`, item.id);
  }
  const updated = updateVerifyItem(db, itemId, { lockedAt: null });
  const active = getActiveRun(db, item.briefId);
  addJournal(db, {
    briefId: item.briefId,
    runId: active?.id ?? null,
    type: "verify_unlocked",
    origin: "human",
    decision: reason,
    evidence: JSON.stringify({ itemId }),
  });
  return updated;
}

export function abandonRun(db: Database, runId: string, reason: string, actor: Actor): Run {
  requireHuman(actor);
  const run = requireOpenRun(db, runId);
  if (!reason.trim()) throw new StateError(REASON_REQUIRED, "needs_user", "Abandoning a run requires a reason");
  const abandoned = updateRun(db, runId, { wrappedAt: now(), outcome: "abandoned" });
  addJournal(db, {
    briefId: run.briefId,
    runId,
    type: "run_abandoned",
    origin: "human",
    decision: reason,
  });
  return abandoned;
}

export function resolveProject(
  db: Database,
  git: GitInfo,
  actor: Actor,
): { project: Project | null; suggestion: Project | null } {
  const byRemote = findProjectByRemote(db, git.remote);
  if (byRemote) return { project: byRemote, suggestion: null };

  const byRoot = git.rootCommit ? findProjectByRootCommit(db, git.rootCommit) : null;
  if (byRoot) {
    addProjectEvent(db, {
      projectId: byRoot.id,
      type: "alias_suggestion",
      origin: actor.kind,
      evidence: JSON.stringify({ remote: git.remote, projectId: byRoot.id }),
    });
    return { project: null, suggestion: byRoot };
  }

  return { project: createProject(db, { remote: git.remote, rootCommit: git.rootCommit }), suggestion: null };
}

export function confirmProjectAlias(
  db: Database,
  projectId: string,
  newRemote: string,
  actor: Actor,
): Project {
  requireHuman(actor);
  const project = confirmAlias(db, projectId, newRemote);
  addProjectEvent(db, {
    projectId,
    type: "alias_confirmed",
    origin: "human",
    evidence: JSON.stringify({ projectId, remote: newRemote }),
  });
  return project;
}

export function deleteBrief(db: Database, briefId: string, actor: Actor): void {
  requireHuman(actor);
  purgeBrief(db, briefId);
}

function requireCommentableBrief(brief: Brief): void {
  if (brief.status === "dropped") {
    throw new StateError("brief_dropped", "needs_user", "A dropped brief cannot be commented");
  }
  if (brief.status === "done") {
    throw new StateError("brief_done", "needs_user", "A done brief cannot be commented");
  }
}

function requireCommentBody(value: unknown): string {
  const body = String(value ?? "").trim();
  if (!body) {
    throw new StateError("comment_body_required", "needs_user", "Comment body is required");
  }
  return body;
}

function requireCommentTitle(value: unknown): string {
  const title = String(value ?? "").trim();
  if (!title) {
    throw new StateError("comment_title_required", "needs_user", "Comment session title is required");
  }
  return title;
}

function sessionTargetText(db: Database, brief: Brief, session: CommentSession): string {
  if (session.field) return brief[session.field];
  if (session.verifyItemId) return getVerifyItem(db, session.verifyItemId)?.text ?? "";
  return "";
}

function quoteSourceForSession(db: Database, session: CommentSession): QuoteSource | null {
  if (session.field) return { kind: "field", field: session.field };
  if (session.verifyItemId) {
    const item = getVerifyItem(db, session.verifyItemId);
    return { kind: "item", itemId: session.verifyItemId, code: item ? item.code : "" };
  }
  return null;
}

function decorateComment(db: Database, brief: Brief, session: CommentSession, comment: BriefComment): BriefComment {
  const targetText = sessionTargetText(db, brief, session);
  return {
    ...comment,
    quoteStale: comment.quote.length > 0 && !targetText.includes(comment.quote),
  };
}

function decorateSession(db: Database, brief: Brief, session: CommentSession): CommentSessionView {
  return {
    ...session,
    comments: listCommentsBySession(db, session.id).map((comment) => decorateComment(db, brief, session, comment)),
    events: listCommentSessionEvents(db, session.id),
  };
}

function normalizeMentions(
  db: Database,
  briefId: string,
  sessionId: string | null,
  raw: unknown,
): CommentMention[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new StateError("comment_mention_invalid", "needs_user", "mentions must be an array");
  }
  const result: CommentMention[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      throw new StateError("comment_mention_invalid", "needs_user", "Each mention must have kind and id");
    }
    const kind = String((item as { kind?: unknown }).kind ?? "");
    const id = String((item as { id?: unknown }).id ?? "");
    if (!id || (kind !== "comment" && kind !== "session")) {
      throw new StateError("comment_mention_invalid", "needs_user", "Each mention must have kind comment or session and an id");
    }
    const key = `${kind}:${id}`;
    if (seen.has(key)) continue;
    if (kind === "comment") {
      const target = getBriefComment(db, id);
      if (!target || !sessionId || target.sessionId !== sessionId) {
        throw new StateError(
          "comment_mention_invalid",
          "needs_user",
          "A comment mention must target a comment in the same session",
        );
      }
    } else {
      const target = getCommentSession(db, id);
      if (!target || target.briefId !== briefId || target.id === sessionId) {
        throw new StateError(
          "comment_mention_invalid",
          "needs_user",
          "A session mention must target another session in the same brief",
        );
      }
    }
    seen.add(key);
    result.push({ kind: kind as "comment" | "session", id });
  }
  return result;
}

export function createCommentSession(
  db: Database,
  briefId: string,
  input: {
    field?: string;
    itemId?: string;
    title?: string;
    body?: string;
    quote?: string;
    mentions?: unknown;
  },
  actor: Actor,
): CommentSessionView {
  const brief = requireBrief(db, briefId);
  requireCommentableBrief(brief);
  const title = requireCommentTitle(input.title);
  const body = requireCommentBody(input.body);
  const hasField = input.field !== undefined && input.field !== null && String(input.field).trim() !== "";
  const hasItem = input.itemId !== undefined && input.itemId !== null && String(input.itemId).trim() !== "";
  if (hasField === hasItem) {
    throw new StateError(
      "comment_target_invalid",
      "needs_user",
      "A comment session needs exactly one target: field or itemId",
    );
  }
  let field: CommentField | null = null;
  let verifyItemId: string | null = null;
  if (hasField) {
    const value = String(input.field);
    if (!COMMENT_FIELDS.includes(value as CommentField)) {
      throw new StateError(
        "comment_target_invalid",
        "needs_user",
        `field must be one of ${COMMENT_FIELDS.join(", ")}`,
      );
    }
    field = value as CommentField;
  } else {
    const item = getVerifyItem(db, String(input.itemId));
    if (!item || item.briefId !== briefId) {
      throw new StateError("comment_target_invalid", "needs_user", "Verify item does not belong to this brief");
    }
    verifyItemId = item.id;
  }
  const mentions = normalizeMentions(db, briefId, null, input.mentions);
  const session = insertCommentSession(db, { briefId, field, verifyItemId, title });
  createCommentSessionEvent(db, { sessionId: session.id, type: "created", origin: actor.kind });
  const quote = String(input.quote ?? "").trim();
  const comment = createBriefCommentRow(db, {
    sessionId: session.id,
    quote,
    quoteSource: quote ? quoteSourceForSession(db, session) : null,
    body,
    origin: actor.kind,
  });
  for (const mention of mentions) addCommentMention(db, comment.id, mention);
  return decorateSession(db, brief, getCommentSession(db, session.id)!);
}

export function addCommentSessionComment(
  db: Database,
  sessionId: string,
  input: { body?: unknown; quote?: unknown; mentions?: unknown },
  actor: Actor,
): BriefComment {
  const session = getCommentSession(db, sessionId);
  if (!session) {
    throw new StateError("session_not_found", "needs_user", `comment session ${sessionId} not found`);
  }
  const brief = requireBrief(db, session.briefId);
  requireCommentableBrief(brief);
  if (session.status !== "open") {
    throw new StateError("session_closed", "needs_user", "This comment session is closed");
  }
  const body = requireCommentBody(input.body);
  const mentions = normalizeMentions(db, brief.id, session.id, input.mentions);
  const at = now();
  const quote = String(input.quote ?? "").trim();
  const comment = createBriefCommentRow(db, {
    sessionId: session.id,
    quote,
    quoteSource: quote ? quoteSourceForSession(db, session) : null,
    body,
    origin: actor.kind,
    createdAt: at,
  });
  for (const mention of mentions) addCommentMention(db, comment.id, mention);
  touchCommentSession(db, session.id, at);
  return decorateComment(db, brief, session, getBriefComment(db, comment.id)!);
}

export function closeCommentSession(db: Database, sessionId: string, actor: Actor): CommentSessionView {
  requireHuman(actor);
  const session = getCommentSession(db, sessionId);
  if (!session) {
    throw new StateError("session_not_found", "needs_user", `comment session ${sessionId} not found`);
  }
  const brief = requireBrief(db, session.briefId);
  requireCommentableBrief(brief);
  if (session.status === "closed") return decorateSession(db, brief, session);
  const at = now();
  const updated = updateCommentSessionStatus(db, session.id, "closed", at);
  createCommentSessionEvent(db, { sessionId: session.id, type: "closed", origin: actor.kind, createdAt: at });
  return decorateSession(db, brief, updated);
}

export function reopenCommentSession(db: Database, sessionId: string, actor: Actor): CommentSessionView {
  requireHuman(actor);
  const session = getCommentSession(db, sessionId);
  if (!session) {
    throw new StateError("session_not_found", "needs_user", `comment session ${sessionId} not found`);
  }
  const brief = requireBrief(db, session.briefId);
  requireCommentableBrief(brief);
  if (session.status === "open") return decorateSession(db, brief, session);
  const at = now();
  const updated = updateCommentSessionStatus(db, session.id, "open", at);
  createCommentSessionEvent(db, { sessionId: session.id, type: "reopened", origin: actor.kind, createdAt: at });
  return decorateSession(db, brief, updated);
}

export function listCommentSessions(
  db: Database,
  briefId: string,
  status: CommentListStatus = "all",
): CommentSessionView[] {
  if (!COMMENT_LIST_STATUSES.includes(status)) {
    throw new StateError(
      "comment_status_invalid",
      "needs_user",
      `status must be one of ${COMMENT_LIST_STATUSES.join(", ")}`,
    );
  }
  const brief = requireBrief(db, briefId);
  const sessions = listCommentSessionsByBrief(db, briefId).map((session) => decorateSession(db, brief, session));
  if (status === "all") return sessions;
  const unread = function (session: CommentSessionView): boolean {
    if (session.status !== "open") return false;
    const last = session.comments[session.comments.length - 1];
    return !!last && last.origin === "human";
  };
  return sessions.filter((session) => (status === "unread" ? unread(session) : !unread(session)));
}
