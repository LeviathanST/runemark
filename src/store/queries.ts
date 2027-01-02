import type { Database } from "bun:sqlite";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { defaultProjectName } from "./project-name.ts";
import type {
  ActorKind,
  AgentSession,
  Brief,
  BriefComment,
  BriefStatus,
  CommentField,
  CommentMention,
  CommentSession,
  CommentSessionEvent,
  CommentSessionEventType,
  CommentSessionStatus,
  JournalEntry,
  JournalType,
  Machine,
  MachineRole,
  Project,
  QuoteSource,
  Run,
  RunOutcome,
  StaleRef,
  VerifyGroup,
  VerifyItem,
  VerifyState,
} from "../types.ts";

export class StoreError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "StoreError";
    this.code = code;
  }
}

export const EVIDENCE_MAX = 8 * 1024;
export const REFS_MAX = 20;
export const REF_MAX = 500;

let lastTimestamp = 0;

export function nowIso(): string {
  const timestamp = Math.max(Date.now(), lastTimestamp + 1);
  lastTimestamp = timestamp;
  return new Date(timestamp).toISOString();
}

function now(): string {
  return nowIso();
}

function parseRefs(raw: string): string[] {
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

type ProjectRow = {
  id: string;
  name: string;
  canonical_remote: string;
  root_commit: string | null;
  created_at: string;
  updated_at: string;
};

function mapProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    canonicalRemote: row.canonical_remote,
    rootCommit: row.root_commit,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

type BriefRow = {
  id: string;
  project_id: string;
  slug: string;
  status: BriefStatus;
  task: string;
  why: string;
  context: string;
  out: string;
  open: string;
  created_at: string;
  updated_at: string;
  ready_at: string | null;
  submitted_at: string | null;
};

function mapBrief(row: BriefRow): Brief {
  return {
    id: row.id,
    projectId: row.project_id,
    slug: row.slug,
    status: row.status,
    task: row.task,
    why: row.why,
    context: row.context,
    out: row.out,
    open: row.open,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    readyAt: row.ready_at,
    submittedAt: row.submitted_at ?? null,
  };
}

type RunRow = {
  id: string;
  brief_id: string;
  attempt: number;
  brief_snapshot: string;
  verify_states: string | null;
  started_at: string;
  wrapped_at: string | null;
  outcome: RunOutcome | null;
  cwd: string;
  branch: string;
  host: string;
  machine_id: string | null;
};

function mapRun(row: RunRow): Run {
  return {
    id: row.id,
    briefId: row.brief_id,
    attempt: row.attempt,
    briefSnapshot: row.brief_snapshot,
    verifyStates: row.verify_states,
    startedAt: row.started_at,
    wrappedAt: row.wrapped_at,
    outcome: row.outcome,
    cwd: row.cwd,
    branch: row.branch,
    host: row.host,
    machineId: row.machine_id,
  };
}

type JournalRow = {
  id: string;
  project_id: string | null;
  brief_id: string | null;
  run_id: string | null;
  type: JournalType;
  origin: ActorKind;
  refs: string;
  decision: string;
  why: string;
  rejected: string;
  evidence: string;
  created_at: string;
};

function mapJournal(row: JournalRow): JournalEntry {
  return {
    id: row.id,
    projectId: row.project_id,
    briefId: row.brief_id,
    runId: row.run_id,
    type: row.type,
    origin: row.origin,
    refs: parseRefs(row.refs),
    decision: row.decision,
    why: row.why,
    rejected: row.rejected,
    evidence: row.evidence,
    createdAt: row.created_at,
  };
}

type VerifyRow = {
  id: string;
  brief_id: string;
  code: string;
  group_name: VerifyGroup;
  text: string;
  state: VerifyState;
  evidence: string;
  reason: string;
  locked_at: string | null;
  updated_at: string;
};

function mapVerify(row: VerifyRow): VerifyItem {
  return {
    id: row.id,
    briefId: row.brief_id,
    code: row.code,
    group: row.group_name,
    text: row.text,
    state: row.state,
    evidence: row.evidence,
    reason: row.reason,
    lockedAt: row.locked_at,
    updatedAt: row.updated_at,
  };
}

export function createProject(
  db: Database,
  input: { remote: string; rootCommit?: string | null; name?: string | null },
): Project {
  const id = randomUUID();
  const at = now();
  const name = input.name?.trim() || defaultProjectName(input.remote);
  db.query(
    "INSERT INTO projects (id, name, canonical_remote, root_commit, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, name, input.remote, input.rootCommit ?? null, at, at);
  return getProject(db, id)!;
}

export function getProject(db: Database, id: string): Project | null {
  const row = db.query("SELECT * FROM projects WHERE id = ?").get(id) as ProjectRow | null;
  return row ? mapProject(row) : null;
}

export function listProjects(db: Database): Project[] {
  const rows = db.query("SELECT * FROM projects ORDER BY created_at DESC").all() as ProjectRow[];
  return rows.map(mapProject);
}

export function findProjectByRemote(db: Database, remote: string): Project | null {
  const row = db
    .query(
      `SELECT p.* FROM projects p
       LEFT JOIN project_aliases a ON a.project_id = p.id
       WHERE p.canonical_remote = ? OR a.remote_url = ?
       LIMIT 1`,
    )
    .get(remote, remote) as ProjectRow | null;
  return row ? mapProject(row) : null;
}

export function findProjectByRootCommit(db: Database, rootCommit: string): Project | null {
  const row = db
    .query("SELECT * FROM projects WHERE root_commit = ? ORDER BY created_at LIMIT 1")
    .get(rootCommit) as ProjectRow | null;
  return row ? mapProject(row) : null;
}

export function addAlias(db: Database, projectId: string, remote: string): void {
  db.query("INSERT INTO project_aliases (project_id, remote_url, created_at) VALUES (?, ?, ?)").run(
    projectId,
    remote,
    now(),
  );
}

export function confirmAlias(db: Database, projectId: string, newRemote: string): Project {
  const project = getProject(db, projectId);
  if (!project) throw new StoreError("project_not_found", `project ${projectId} not found`);
  const apply = db.transaction(() => {
    db.query("DELETE FROM project_aliases WHERE remote_url = ?").run(newRemote);
    db.query("INSERT OR IGNORE INTO project_aliases (project_id, remote_url, created_at) VALUES (?, ?, ?)").run(
      projectId,
      project.canonicalRemote,
      now(),
    );
    db.query("UPDATE projects SET canonical_remote = ?, updated_at = ? WHERE id = ?").run(
      newRemote,
      now(),
      projectId,
    );
  });
  apply();
  return getProject(db, projectId)!;
}

export function createBrief(
  db: Database,
  input: {
    projectId: string;
    slug: string;
    task: string;
    why: string;
    context?: string;
    out?: string;
    open?: string;
  },
): Brief {
  const id = randomUUID();
  const at = now();
  db.query(
    `INSERT INTO briefs
      (id, project_id, slug, status, task, why, context, out, open, created_at, updated_at, ready_at, submitted_at)
     VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
  ).run(
    id,
    input.projectId,
    input.slug,
    input.task,
    input.why,
    input.context ?? "",
    input.out ?? "",
    input.open ?? "",
    at,
    at,
  );
  return getBrief(db, id)!;
}

export function getBrief(db: Database, id: string): Brief | null {
  const row = db.query("SELECT * FROM briefs WHERE id = ?").get(id) as BriefRow | null;
  return row ? mapBrief(row) : null;
}

export function listBriefs(db: Database, projectId?: string): Brief[] {
  const rows = projectId
    ? (db.query("SELECT * FROM briefs WHERE project_id = ? ORDER BY created_at DESC").all(projectId) as BriefRow[])
    : (db.query("SELECT * FROM briefs ORDER BY created_at DESC").all() as BriefRow[]);
  return rows.map(mapBrief);
}

export type BriefPatch = Partial<
  Pick<Brief, "slug" | "task" | "why" | "context" | "out" | "open" | "status" | "readyAt" | "submittedAt">
>;

export function updateBriefFields(db: Database, id: string, patch: BriefPatch): Brief {
  const columns: string[] = [];
  const values: (string | null)[] = [];
  const fieldMap: Record<keyof BriefPatch, string> = {
    slug: "slug",
    task: "task",
    why: "why",
    context: "context",
    out: "out",
    open: "open",
    status: "status",
    readyAt: "ready_at",
    submittedAt: "submitted_at",
  };

  for (const key of Object.keys(fieldMap) as (keyof BriefPatch)[]) {
    if (patch[key] === undefined) continue;
    columns.push(`${fieldMap[key]} = ?`);
    values.push(patch[key] as string | null);
  }

  if (!columns.length) return getBrief(db, id)!;
  columns.push("updated_at = ?");
  values.push(now());
  db.query(`UPDATE briefs SET ${columns.join(", ")} WHERE id = ?`).run(...values, id);
  return getBrief(db, id)!;
}

export function touchBrief(db: Database, id: string): void {
  db.query("UPDATE briefs SET updated_at = ? WHERE id = ?").run(now(), id);
}

export function markBriefSubmitted(db: Database, id: string, at = now()): Brief {
  db.query("UPDATE briefs SET submitted_at = ?, updated_at = ? WHERE id = ?").run(at, at, id);
  return getBrief(db, id)!;
}

export function purgeBrief(db: Database, id: string): void {
  db.query("DELETE FROM briefs WHERE id = ?").run(id);
}

export function createRun(
  db: Database,
  input: {
    briefId: string;
    attempt: number;
    briefSnapshot: string;
    cwd?: string;
    branch?: string;
    host?: string;
    machineId?: string | null;
  },
): Run {
  const id = randomUUID();
  db.query(
    `INSERT INTO runs
      (id, brief_id, attempt, brief_snapshot, verify_states, started_at, wrapped_at, outcome, cwd, branch, host, machine_id)
     VALUES (?, ?, ?, ?, NULL, ?, NULL, NULL, ?, ?, ?, ?)`,
  ).run(
    id,
    input.briefId,
    input.attempt,
    input.briefSnapshot,
    now(),
    input.cwd ?? "",
    input.branch ?? "",
    input.host ?? "",
    input.machineId ?? null,
  );
  return getRun(db, id)!;
}

export function getRun(db: Database, id: string): Run | null {
  const row = db.query("SELECT * FROM runs WHERE id = ?").get(id) as RunRow | null;
  return row ? mapRun(row) : null;
}

export function listRunsByBrief(db: Database, briefId: string): Run[] {
  const rows = db
    .query("SELECT * FROM runs WHERE brief_id = ? ORDER BY attempt DESC")
    .all(briefId) as RunRow[];
  return rows.map(mapRun);
}

export function getActiveRun(db: Database, briefId: string): Run | null {
  const row = db
    .query("SELECT * FROM runs WHERE brief_id = ? AND wrapped_at IS NULL ORDER BY attempt DESC LIMIT 1")
    .get(briefId) as RunRow | null;
  return row ? mapRun(row) : null;
}

export function nextAttempt(db: Database, briefId: string): number {
  const row = db.query("SELECT COALESCE(MAX(attempt), 0) AS max_attempt FROM runs WHERE brief_id = ?").get(briefId) as {
    max_attempt: number;
  };
  return row.max_attempt + 1;
}

export function updateRun(
  db: Database,
  id: string,
  patch: Partial<Pick<Run, "verifyStates" | "wrappedAt" | "outcome">>,
): Run {
  const columns: string[] = [];
  const values: (string | null)[] = [];
  if (patch.verifyStates !== undefined) {
    columns.push("verify_states = ?");
    values.push(patch.verifyStates);
  }
  if (patch.wrappedAt !== undefined) {
    columns.push("wrapped_at = ?");
    values.push(patch.wrappedAt);
  }
  if (patch.outcome !== undefined) {
    columns.push("outcome = ?");
    values.push(patch.outcome);
  }
  if (columns.length) {
    db.query(`UPDATE runs SET ${columns.join(", ")} WHERE id = ?`).run(...values, id);
  }
  return getRun(db, id)!;
}

export function attachSession(
  db: Database,
  runId: string,
  sessionId: string,
  hostRef = "",
): { attached: boolean; resumed: boolean } {
  const existing = db
    .query("SELECT 1 FROM run_sessions WHERE run_id = ? AND opencode_session_id = ?")
    .get(runId, sessionId);
  if (existing) return { attached: false, resumed: true };
  db.query(
    "INSERT INTO run_sessions (run_id, opencode_session_id, host_ref, attached_at) VALUES (?, ?, ?, ?)",
  ).run(runId, sessionId, hostRef, now());
  return { attached: true, resumed: false };
}

export function listSessionsByRun(
  db: Database,
  runId: string,
): { opencodeSessionId: string; hostRef: string; attachedAt: string }[] {
  const rows = db
    .query(
      "SELECT opencode_session_id, host_ref, attached_at FROM run_sessions WHERE run_id = ? ORDER BY attached_at ASC",
    )
    .all(runId) as { opencode_session_id: string; host_ref: string; attached_at: string }[];
  return rows.map((row) => ({
    opencodeSessionId: row.opencode_session_id,
    hostRef: row.host_ref,
    attachedAt: row.attached_at,
  }));
}

type AgentSessionRow = {
  session_key: string;
  session_id: string | null;
  host_ref: string;
  project_id: string;
  brief_id: string | null;
  attached_at: string;
  last_seen_at: string;
};

function mapAgentSession(row: AgentSessionRow): AgentSession {
  return {
    sessionKey: row.session_key,
    sessionId: row.session_id,
    hostRef: row.host_ref,
    projectId: row.project_id,
    briefId: row.brief_id,
    attachedAt: row.attached_at,
    lastSeenAt: row.last_seen_at,
  };
}

export function createAgentSession(
  db: Database,
  input: {
    sessionKey: string;
    sessionId?: string | null;
    hostRef: string;
    projectId: string;
    briefId: string | null;
    attachedAt?: string;
  },
): AgentSession {
  const at = input.attachedAt ?? now();
  db.query(
    `INSERT INTO agent_sessions
      (session_key, session_id, host_ref, project_id, brief_id, attached_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(input.sessionKey, input.sessionId ?? null, input.hostRef, input.projectId, input.briefId, at, at);
  return getAgentSessionByKey(db, input.sessionKey)!;
}

export function getAgentSessionByKey(db: Database, key: string): AgentSession | null {
  const row = db.query("SELECT * FROM agent_sessions WHERE session_key = ?").get(key) as AgentSessionRow | null;
  return row ? mapAgentSession(row) : null;
}

export function findAgentSessionByHostSession(
  db: Database,
  hostRef: string,
  sessionId: string,
): AgentSession | null {
  const row = db
    .query("SELECT * FROM agent_sessions WHERE host_ref = ? AND session_id = ?")
    .get(hostRef, sessionId) as AgentSessionRow | null;
  return row ? mapAgentSession(row) : null;
}

export function findAgentSessionsByHostSessionId(db: Database, sessionId: string): AgentSession[] {
  const rows = db
    .query("SELECT * FROM agent_sessions WHERE session_id = ? ORDER BY last_seen_at DESC")
    .all(sessionId) as AgentSessionRow[];
  return rows.map(mapAgentSession);
}

export function findLatestRunForSession(db: Database, sessionId: string): Run | null {
  const row = db
    .query(
      `SELECT r.* FROM runs r
       JOIN run_sessions rs ON rs.run_id = r.id
       WHERE rs.opencode_session_id = ?
       ORDER BY rs.attached_at DESC
       LIMIT 1`,
    )
    .get(sessionId) as RunRow | null;
  return row ? mapRun(row) : null;
}

export function updateAgentSession(
  db: Database,
  key: string,
  patch: Partial<Pick<AgentSession, "sessionId" | "hostRef" | "projectId" | "briefId" | "attachedAt" | "lastSeenAt">>,
): AgentSession | null {
  const columns: string[] = [];
  const values: (string | null)[] = [];
  const fieldMap: Record<
    keyof Pick<AgentSession, "sessionId" | "hostRef" | "projectId" | "briefId" | "attachedAt" | "lastSeenAt">,
    string
  > = {
    sessionId: "session_id",
    hostRef: "host_ref",
    projectId: "project_id",
    briefId: "brief_id",
    attachedAt: "attached_at",
    lastSeenAt: "last_seen_at",
  };
  for (const keyField of Object.keys(fieldMap) as (keyof typeof fieldMap)[]) {
    if (patch[keyField] === undefined) continue;
    columns.push(`${fieldMap[keyField]} = ?`);
    values.push(patch[keyField] as string | null);
  }
  if (columns.length) {
    db.query(`UPDATE agent_sessions SET ${columns.join(", ")} WHERE session_key = ?`).run(...values, key);
  }
  return getAgentSessionByKey(db, key);
}

export function listAgentSessionsForBrief(db: Database, briefId: string): AgentSession[] {
  const rows = db
    .query("SELECT * FROM agent_sessions WHERE brief_id = ? ORDER BY last_seen_at DESC")
    .all(briefId) as AgentSessionRow[];
  return rows.map(mapAgentSession);
}

export function expireAgentSessionsForBrief(db: Database, briefId: string, exceptKey?: string): void {
  if (exceptKey) {
    db.query("UPDATE agent_sessions SET last_seen_at = ? WHERE brief_id = ? AND session_key != ?").run(
      "1970-01-01T00:00:00.000Z",
      briefId,
      exceptKey,
    );
  } else {
    db.query("UPDATE agent_sessions SET last_seen_at = ? WHERE brief_id = ?").run(
      "1970-01-01T00:00:00.000Z",
      briefId,
    );
  }
}

const AGENT_JOURNAL_TYPES: JournalType[] = ["decision", "correction", "constraint", "dead_end"];

export function isAgentJournalType(type: JournalType): boolean {
  return AGENT_JOURNAL_TYPES.includes(type);
}

function validateJournal(input: {
  type: JournalType;
  refs: string[];
  decision: string;
  why: string;
  rejected: string;
  evidence: string;
}): void {
  if (!Array.isArray(input.refs) || input.refs.some((ref) => typeof ref !== "string")) {
    throw new StoreError("journal_refs_invalid", "refs must be an array of strings");
  }
  if (input.refs.length > REFS_MAX) {
    throw new StoreError("journal_refs_too_many", `refs may hold at most ${REFS_MAX} items`);
  }
  if (input.refs.some((ref) => ref.length > REF_MAX)) {
    throw new StoreError("journal_ref_too_long", `each ref may hold at most ${REF_MAX} characters`);
  }
  if (input.evidence.length > EVIDENCE_MAX) {
    throw new StoreError("journal_evidence_too_long", `evidence may hold at most ${EVIDENCE_MAX} characters`);
  }
  if (AGENT_JOURNAL_TYPES.includes(input.type)) {
    if (!input.decision.trim()) throw new StoreError("journal_decision_required", "decision is required");
    if (!input.why.trim()) throw new StoreError("journal_why_required", "why is required");
    if (input.type === "decision" && !input.rejected.trim()) {
      throw new StoreError("journal_rejected_required", "decision entries require rejected");
    }
  }
}

function insertJournal(
  db: Database,
  owner: { briefId?: string | null; projectId?: string | null },
  input: {
    runId?: string | null;
    type: JournalType;
    origin: ActorKind;
    refs?: string[];
    decision?: string;
    why?: string;
    rejected?: string;
    evidence?: string;
  },
): JournalEntry {
  const briefId = owner.briefId ?? null;
  const projectId = owner.projectId ?? null;
  if ((briefId === null) === (projectId === null)) {
    throw new StoreError(
      "journal_owner_invalid",
      "a journal row must belong to exactly one of a brief or a project",
    );
  }

  const refs = input.refs ?? [];
  const decision = input.decision ?? "";
  const why = input.why ?? "";
  const rejected = input.rejected ?? "";
  const evidence = input.evidence ?? "";
  validateJournal({ type: input.type, refs, decision, why, rejected, evidence });

  const id = randomUUID();
  db.query(
    `INSERT INTO journal
      (id, project_id, brief_id, run_id, type, origin, refs, decision, why, rejected, evidence, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    projectId,
    briefId,
    input.runId ?? null,
    input.type,
    input.origin,
    JSON.stringify(refs),
    decision,
    why,
    rejected,
    evidence,
    now(),
  );
  return getJournal(db, id)!;
}

export function addJournal(
  db: Database,
  input: {
    briefId?: string | null;
    projectId?: string | null;
    runId?: string | null;
    type: JournalType;
    origin: ActorKind;
    refs?: string[];
    decision?: string;
    why?: string;
    rejected?: string;
    evidence?: string;
  },
): JournalEntry {
  return insertJournal(db, { briefId: input.briefId, projectId: input.projectId }, input);
}

export function addProjectEvent(
  db: Database,
  input: {
    projectId: string;
    type: JournalType;
    origin: ActorKind;
    refs?: string[];
    decision?: string;
    why?: string;
    rejected?: string;
    evidence?: string;
  },
): JournalEntry {
  return insertJournal(db, { projectId: input.projectId }, input);
}

export function getJournal(db: Database, id: string): JournalEntry | null {
  const row = db.query("SELECT * FROM journal WHERE id = ?").get(id) as JournalRow | null;
  return row ? mapJournal(row) : null;
}

export function listJournalByRun(db: Database, runId: string): JournalEntry[] {
  const rows = db
    .query("SELECT * FROM journal WHERE run_id = ? ORDER BY created_at ASC, rowid ASC")
    .all(runId) as JournalRow[];
  return rows.map(mapJournal);
}

export function listJournalByBrief(db: Database, briefId: string): JournalEntry[] {
  const rows = db
    .query("SELECT * FROM journal WHERE brief_id = ? ORDER BY created_at ASC, rowid ASC")
    .all(briefId) as JournalRow[];
  return rows.map(mapJournal);
}

export function listJournalByProject(db: Database, projectId: string): JournalEntry[] {
  const rows = db
    .query("SELECT * FROM journal WHERE project_id = ? ORDER BY created_at ASC, rowid ASC")
    .all(projectId) as JournalRow[];
  return rows.map(mapJournal);
}

export function countAgentJournal(db: Database, runId: string): number {
  const row = db
    .query(
      `SELECT COUNT(*) AS count FROM journal
       WHERE run_id = ? AND origin = 'agent'
         AND type IN ('decision', 'correction', 'constraint', 'dead_end')`,
    )
    .get(runId) as { count: number };
  return row.count;
}

function refFilePath(ref: string): string {
  const match = /^(.*):\d+(?::\d+)?$/.exec(ref);
  return match ? match[1] : ref;
}

export function refLine(ref: string): number | null {
  const match = /:(\d+)(?::\d+)?$/.exec(ref);
  return match ? Number(match[1]) : null;
}

const URL_REF = /^[a-z][a-z0-9+.-]*:\/\//i;

export function isPathRef(ref: string): boolean {
  if (URL_REF.test(ref)) return false;
  const path = refFilePath(ref);
  return path.includes("/") || /\.[A-Za-z0-9]+$/.test(path);
}

function anchorPath(path: string, baseDir: string): string {
  return isAbsolute(path) ? path : resolve(baseDir, path);
}

function hashFile(absolutePath: string): string | null {
  try {
    return createHash("sha256").update(readFileSync(absolutePath)).digest("hex");
  } catch {
    return null;
  }
}

const EXCERPT_MAX = 1024;
const REF_FILE_MAX = 200000;

function readExcerpt(absolutePath: string, line: number): { line: number; text: string } | null {
  let text: string;
  try {
    text = readFileSync(absolutePath, "utf8");
  } catch {
    return null;
  }
  const lines = text.split(/\r?\n/);
  if (line < 1 || line > lines.length) return null;
  const row = lines[line - 1];
  const clipped = row.length > EXCERPT_MAX ? row.slice(0, EXCERPT_MAX) + "…" : row;
  return { line, text: clipped };
}

export type JournalAnchor = {
  ref: string;
  path: string;
  hash: string | null;
  excerpt: string | null;
  excerptLine: number | null;
  createdAt: string;
};

export function getAnchor(db: Database, journalId: string, ref: string): JournalAnchor | null {
  const row = db
    .query(
      `SELECT ref, path, hash, excerpt, excerpt_line, created_at
       FROM journal_anchors WHERE journal_id = ? AND ref = ?`,
    )
    .get(journalId, ref) as {
    ref: string;
    path: string;
    hash: string | null;
    excerpt: string | null;
    excerpt_line: number | null;
    created_at: string;
  } | null;
  if (!row) return null;
  return {
    ref: row.ref,
    path: row.path,
    hash: row.hash,
    excerpt: row.excerpt,
    excerptLine: row.excerpt_line,
    createdAt: row.created_at,
  };
}

export type RefView =
  | { kind: "line"; content: string; line: number; capturedAt: string; truncated: boolean }
  | { kind: "file"; content: string | null; truncated: boolean; missing?: boolean }
  | { kind: "none" };

export function readRefView(db: Database, journalId: string, ref: string, baseDir: string): RefView {
  const line = refLine(ref);
  if (line !== null) {
    const anchor = getAnchor(db, journalId, ref);
    if (!anchor) return { kind: "none" };
    return {
      kind: "line",
      content: anchor.excerpt || "",
      line: anchor.excerptLine || line,
      capturedAt: anchor.createdAt,
      truncated: false,
    };
  }
  if (!isPathRef(ref)) return { kind: "none" };
  try {
    const raw = readFileSync(anchorPath(refFilePath(ref), baseDir), "utf8");
    const truncated = raw.length > REF_FILE_MAX;
    return { kind: "file", content: truncated ? raw.slice(0, REF_FILE_MAX) : raw, truncated };
  } catch {
    return { kind: "file", content: null, truncated: false, missing: true };
  }
}

export function recordAnchors(db: Database, journalId: string, refs: string[], baseDir: string): void {
  const at = now();
  for (const ref of refs) {
    if (!isPathRef(ref)) continue;
    const path = refFilePath(ref);
    const absolute = anchorPath(path, baseDir);
    const hash = hashFile(absolute);
    const line = refLine(ref);
    const excerpt = line !== null ? readExcerpt(absolute, line) : null;
    db.query(
      `INSERT OR REPLACE INTO journal_anchors
        (journal_id, ref, path, hash, exists_at_write, created_at, excerpt, excerpt_line)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      journalId,
      ref,
      path,
      hash,
      hash ? 1 : 0,
      at,
      excerpt ? excerpt.text : null,
      excerpt ? excerpt.line : null,
    );
  }
}

export function checkAnchors(db: Database, journalId: string, baseDir: string): StaleRef[] {
  const rows = db
    .query("SELECT ref, path, hash FROM journal_anchors WHERE journal_id = ?")
    .all(journalId) as { ref: string; path: string; hash: string | null }[];
  const stale: StaleRef[] = [];

  for (const row of rows) {
    const current = hashFile(anchorPath(row.path, baseDir));
    if (row.hash === null) {
      if (current === null) stale.push({ ref: row.ref, status: "missing" });
      else stale.push({ ref: row.ref, status: "appeared" });
      continue;
    }
    if (current === null) {
      stale.push({ ref: row.ref, status: "missing" });
      continue;
    }
    if (current !== row.hash) stale.push({ ref: row.ref, status: "changed" });
  }
  return stale;
}

export function staleRefsForEntry(db: Database, entry: JournalEntry, baseDir: string): StaleRef[] {
  const anchors = db
    .query("SELECT ref FROM journal_anchors WHERE journal_id = ?")
    .all(entry.id) as { ref: string }[];
  const anchored = new Set(anchors.map((row) => row.ref));
  const stale = checkAnchors(db, entry.id, baseDir);
  for (const ref of entry.refs) {
    if (isPathRef(ref) && !anchored.has(ref)) stale.push({ ref, status: "no_anchor" });
  }
  return stale;
}

export function createVerifyItem(
  db: Database,
  input: { briefId: string; code: string; group: VerifyGroup; text: string; state?: VerifyState },
): VerifyItem {
  const id = randomUUID();
  db.query(
    `INSERT INTO verify_items (id, brief_id, code, group_name, text, state, evidence, reason, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, '', '', ?)`,
  ).run(id, input.briefId, input.code, input.group, input.text, input.state ?? "chưa-làm", now());
  return getVerifyItem(db, id)!;
}

export function getVerifyItem(db: Database, id: string): VerifyItem | null {
  const row = db.query("SELECT * FROM verify_items WHERE id = ?").get(id) as VerifyRow | null;
  return row ? mapVerify(row) : null;
}

export function listVerifyByBrief(db: Database, briefId: string): VerifyItem[] {
  const rows = db
    .query("SELECT * FROM verify_items WHERE brief_id = ? ORDER BY code ASC")
    .all(briefId) as VerifyRow[];
  return rows.map(mapVerify);
}

export function updateVerifyItem(
  db: Database,
  id: string,
  patch: Partial<Pick<VerifyItem, "state" | "evidence" | "reason" | "lockedAt" | "text" | "group">>,
): VerifyItem {
  const columns: string[] = [];
  const values: (string | null)[] = [];
  if (patch.state !== undefined) {
    columns.push("state = ?");
    values.push(patch.state);
  }
  if (patch.text !== undefined) {
    columns.push("text = ?");
    values.push(patch.text);
  }
  if (patch.group !== undefined) {
    columns.push("group_name = ?");
    values.push(patch.group);
  }
  if (patch.evidence !== undefined) {
    if (patch.evidence.length > EVIDENCE_MAX) {
      throw new StoreError("verify_evidence_too_long", `evidence may hold at most ${EVIDENCE_MAX} characters`);
    }
    columns.push("evidence = ?");
    values.push(patch.evidence);
  }
  if (patch.reason !== undefined) {
    columns.push("reason = ?");
    values.push(patch.reason);
  }
  if (patch.lockedAt !== undefined) {
    columns.push("locked_at = ?");
    values.push(patch.lockedAt);
  }
  if (columns.length) {
    columns.push("updated_at = ?");
    values.push(now());
    db.query(`UPDATE verify_items SET ${columns.join(", ")} WHERE id = ?`).run(...values, id);
  }
  return getVerifyItem(db, id)!;
}

export function removeVerifyItem(db: Database, id: string): void {
  db.query("DELETE FROM verify_items WHERE id = ?").run(id);
}

export function latestVerifyActor(db: Database, itemId: string): ActorKind | null {
  const rows = db
    .query("SELECT origin, evidence FROM journal WHERE type = 'verify_changed' ORDER BY created_at DESC, rowid DESC")
    .all() as { origin: ActorKind; evidence: string }[];
  for (const row of rows) {
    try {
      const payload = JSON.parse(row.evidence) as { itemId?: string };
      if (payload.itemId === itemId) return row.origin;
    } catch {
      continue;
    }
  }
  return null;
}

type MachineRow = {
  id: string;
  label: string;
  role: MachineRole;
  created_at: string;
  revoked_at: string | null;
};

function mapMachine(row: MachineRow): Machine {
  return {
    id: row.id,
    label: row.label,
    role: row.role,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createMachine(
  db: Database,
  input: { label: string; role: MachineRole },
): { machine: Machine; token: string } {
  const id = randomUUID();
  const token = randomBytes(32).toString("hex");
  db.query(
    "INSERT INTO machines (id, label, token_hash, role, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)",
  ).run(id, input.label, hashToken(token), input.role, now());
  const row = db.query("SELECT * FROM machines WHERE id = ?").get(id) as MachineRow;
  return { machine: mapMachine(row), token };
}

export function findMachineByToken(db: Database, token: string): Machine | null {
  const row = db
    .query("SELECT * FROM machines WHERE token_hash = ? AND revoked_at IS NULL")
    .get(hashToken(token)) as MachineRow | null;
  return row ? mapMachine(row) : null;
}

export function listMachines(db: Database): Machine[] {
  const rows = db.query("SELECT * FROM machines ORDER BY created_at ASC").all() as MachineRow[];
  return rows.map(mapMachine);
}

export function revokeMachine(db: Database, id: string): void {
  db.query("UPDATE machines SET revoked_at = ? WHERE id = ?").run(now(), id);
}

type CommentSessionRow = {
  id: string;
  brief_id: string;
  field: CommentField | null;
  verify_item_id: string | null;
  title: string;
  status: CommentSessionStatus;
  created_at: string;
  updated_at: string;
};

function mapCommentSession(row: CommentSessionRow): CommentSession {
  return {
    id: row.id,
    briefId: row.brief_id,
    field: row.field,
    verifyItemId: row.verify_item_id,
    title: row.title,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

type BriefCommentRow = {
  id: string;
  session_id: string;
  quote: string;
  quote_source: string;
  body: string;
  origin: ActorKind;
  created_at: string;
};

const QUOTE_FIELDS: CommentField[] = ["task", "why", "context", "out", "open"];

function parseQuoteSource(raw: string): QuoteSource | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { kind?: unknown; field?: unknown; itemId?: unknown; code?: unknown };
    if (value && value.kind === "field" && typeof value.field === "string" && QUOTE_FIELDS.includes(value.field as CommentField)) {
      return { kind: "field", field: value.field as CommentField };
    }
    if (value && value.kind === "item" && typeof value.itemId === "string" && typeof value.code === "string") {
      return { kind: "item", itemId: value.itemId, code: value.code };
    }
  } catch {
    return null;
  }
  return null;
}

type CommentMentionRow = {
  id: string;
  comment_id: string;
  target_comment_id: string | null;
  target_session_id: string | null;
};

function mapMention(row: CommentMentionRow): CommentMention {
  return row.target_comment_id
    ? { kind: "comment", id: row.target_comment_id }
    : { kind: "session", id: row.target_session_id! };
}

export function listCommentMentions(db: Database, commentId: string): CommentMention[] {
  const rows = db
    .query("SELECT * FROM comment_mentions WHERE comment_id = ? ORDER BY rowid ASC")
    .all(commentId) as CommentMentionRow[];
  return rows.map(mapMention);
}

function mapBriefComment(db: Database, row: BriefCommentRow): BriefComment {
  return {
    id: row.id,
    sessionId: row.session_id,
    quote: row.quote,
    quoteSource: parseQuoteSource(row.quote_source),
    body: row.body,
    origin: row.origin,
    createdAt: row.created_at,
    mentions: listCommentMentions(db, row.id),
    quoteStale: false,
  };
}

export function createCommentSession(
  db: Database,
  input: {
    briefId: string;
    field?: CommentField | null;
    verifyItemId?: string | null;
    title: string;
    status?: CommentSessionStatus;
    createdAt?: string;
  },
): CommentSession {
  const id = randomUUID();
  const at = input.createdAt ?? now();
  db.query(
    `INSERT INTO comment_sessions
      (id, brief_id, field, verify_item_id, title, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.briefId,
    input.field ?? null,
    input.verifyItemId ?? null,
    input.title,
    input.status ?? "open",
    at,
    at,
  );
  return getCommentSession(db, id)!;
}

export function getCommentSession(db: Database, id: string): CommentSession | null {
  const row = db.query("SELECT * FROM comment_sessions WHERE id = ?").get(id) as CommentSessionRow | null;
  return row ? mapCommentSession(row) : null;
}

export function listCommentSessionsByBrief(db: Database, briefId: string): CommentSession[] {
  const rows = db
    .query("SELECT * FROM comment_sessions WHERE brief_id = ? ORDER BY created_at DESC, rowid DESC")
    .all(briefId) as CommentSessionRow[];
  return rows.map(mapCommentSession);
}

export function updateCommentSessionStatus(
  db: Database,
  id: string,
  status: CommentSessionStatus,
  at = now(),
): CommentSession {
  db.query("UPDATE comment_sessions SET status = ?, updated_at = ? WHERE id = ?").run(status, at, id);
  return getCommentSession(db, id)!;
}

export function touchCommentSession(db: Database, id: string, at = now()): void {
  db.query("UPDATE comment_sessions SET updated_at = ? WHERE id = ?").run(at, id);
}

export function createBriefCommentRow(
  db: Database,
  input: {
    sessionId: string;
    quote?: string;
    quoteSource?: QuoteSource | null;
    body: string;
    origin: ActorKind;
    createdAt?: string;
  },
): BriefComment {
  const id = randomUUID();
  const at = input.createdAt ?? now();
  db.query(
    `INSERT INTO brief_comments (id, session_id, quote, quote_source, body, origin, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.sessionId,
    input.quote ?? "",
    input.quote && input.quoteSource ? JSON.stringify(input.quoteSource) : "",
    input.body,
    input.origin,
    at,
  );
  return getBriefComment(db, id)!;
}

export function getBriefComment(db: Database, id: string): BriefComment | null {
  const row = db.query("SELECT * FROM brief_comments WHERE id = ?").get(id) as BriefCommentRow | null;
  return row ? mapBriefComment(db, row) : null;
}

export function listCommentsBySession(db: Database, sessionId: string): BriefComment[] {
  const rows = db
    .query("SELECT * FROM brief_comments WHERE session_id = ? ORDER BY created_at ASC, rowid ASC")
    .all(sessionId) as BriefCommentRow[];
  return rows.map((row) => mapBriefComment(db, row));
}

export function addCommentMention(db: Database, commentId: string, mention: CommentMention): void {
  db.query(
    `INSERT INTO comment_mentions (id, comment_id, target_comment_id, target_session_id)
     VALUES (?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    commentId,
    mention.kind === "comment" ? mention.id : null,
    mention.kind === "session" ? mention.id : null,
  );
}

type CommentSessionEventRow = {
  id: string;
  session_id: string;
  type: CommentSessionEventType;
  origin: ActorKind;
  detail: string;
  created_at: string;
};

export function createCommentSessionEvent(
  db: Database,
  input: {
    sessionId: string;
    type: CommentSessionEventType;
    origin: ActorKind;
    detail?: string;
    createdAt?: string;
  },
): CommentSessionEvent {
  const id = randomUUID();
  const at = input.createdAt ?? now();
  db.query(
    `INSERT INTO comment_session_events (id, session_id, type, origin, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, input.sessionId, input.type, input.origin, input.detail ?? "", at);
  return {
    id,
    sessionId: input.sessionId,
    type: input.type,
    origin: input.origin,
    detail: input.detail ?? "",
    createdAt: at,
  };
}

export function listCommentSessionEvents(db: Database, sessionId: string): CommentSessionEvent[] {
  const rows = db
    .query("SELECT * FROM comment_session_events WHERE session_id = ? ORDER BY created_at ASC, rowid ASC")
    .all(sessionId) as CommentSessionEventRow[];
  return rows.map((row) => ({
    id: row.id,
    sessionId: row.session_id,
    type: row.type,
    origin: row.origin,
    detail: row.detail,
    createdAt: row.created_at,
  }));
}

export function countOpenSessionsByBrief(db: Database): Map<string, number> {
  const rows = db
    .query("SELECT brief_id, COUNT(*) AS count FROM comment_sessions WHERE status = 'open' GROUP BY brief_id")
    .all() as { brief_id: string; count: number }[];
  return new Map(rows.map((row) => [row.brief_id, row.count]));
}
