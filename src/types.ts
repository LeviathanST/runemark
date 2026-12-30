export type ActorKind = "human" | "agent";

export type Actor = {
  kind: ActorKind;
  id: string;
};

export type Project = {
  id: string;
  name: string;
  canonicalRemote: string;
  rootCommit: string | null;
  createdAt: string;
  updatedAt: string;
};

export type BriefStatus = "draft" | "ready" | "dropped" | "done";

export type Brief = {
  id: string;
  projectId: string;
  slug: string;
  status: BriefStatus;
  task: string;
  why: string;
  context: string;
  out: string;
  open: string;
  createdAt: string;
  updatedAt: string;
  readyAt: string | null;
};

export type RunOutcome = "wrapped" | "abandoned" | "stalled";

export type Run = {
  id: string;
  briefId: string;
  attempt: number;
  briefSnapshot: string;
  verifyStates: string | null;
  startedAt: string;
  wrappedAt: string | null;
  outcome: RunOutcome | null;
  cwd: string;
  branch: string;
  host: string;
  machineId: string | null;
};

export type JournalType =
  | "decision"
  | "correction"
  | "constraint"
  | "dead_end"
  | "run_started"
  | "session_attached"
  | "session_resumed"
  | "gate_approved"
  | "brief_changed"
  | "verify_changed"
  | "verify_unlocked"
  | "wrap_rejected"
  | "wrap_declared_empty"
  | "run_wrapped"
  | "run_abandoned"
  | "alias_suggestion"
  | "alias_confirmed"
  | "tool_failed";

export type JournalEntry = {
  id: string;
  projectId: string | null;
  briefId: string | null;
  runId: string | null;
  type: JournalType;
  origin: ActorKind;
  refs: string[];
  decision: string;
  why: string;
  rejected: string;
  evidence: string;
  createdAt: string;
};

export type VerifyGroup = "agent" | "human";

export type VerifyState =
  | "chưa-làm"
  | "đạt"
  | "chưa-đạt"
  | "chưa-kiểm"
  | "chờ-human";

export type VerifyItem = {
  id: string;
  briefId: string;
  code: string;
  group: VerifyGroup;
  text: string;
  state: VerifyState;
  evidence: string;
  reason: string;
  lockedAt: string | null;
  updatedAt: string;
};

export type GitInfo = {
  remote: string;
  rootCommit: string;
};

export type StaleRef = {
  ref: string;
  status: "changed" | "missing" | "appeared" | "no_anchor";
};

export type MachineRole = "human" | "agent";

export type Machine = {
  id: string;
  label: string;
  role: MachineRole;
  createdAt: string;
  revokedAt: string | null;
};

export type CommentField = "task" | "why" | "context" | "out" | "open";

export type CommentListStatus = "unread" | "read" | "all";

export type BriefComment = {
  id: string;
  briefId: string;
  parentId: string | null;
  field: CommentField | null;
  verifyItemId: string | null;
  quote: string;
  body: string;
  origin: ActorKind;
  resolvedAt: string | null;
  createdAt: string;
};

export type BriefCommentThread = BriefComment & {
  replies: BriefComment[];
  quoteStale: boolean;
};
