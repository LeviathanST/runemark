export type IssueKind = "self_fixable" | "needs_user";

export type Issue = {
  code: string;
  kind: IssueKind;
  message: string;
  itemId?: string;
};

const HUMAN_BARRIER_CODES = new Set(["human_only", "verify_human_requires_human"]);
const HUMAN_BARRIER_NOTE = "This is a deliberate human-only barrier; ask the human to handle it.";

function withHumanBarrierNote(code: string, message: string): string {
  if (!HUMAN_BARRIER_CODES.has(code) || message.includes(HUMAN_BARRIER_NOTE)) return message;
  return `${message.trim().replace(/\.+$/, "")}. ${HUMAN_BARRIER_NOTE}`;
}

export class StateError extends Error {
  code: string;
  kind: IssueKind;
  itemId?: string;
  issues: Issue[];

  constructor(code: string, kind: IssueKind, message: string, itemId?: string) {
    const text = withHumanBarrierNote(code, message);
    super(text);
    this.name = "StateError";
    this.code = code;
    this.kind = kind;
    this.itemId = itemId;
    this.issues = [{ code, kind, message: text, itemId }];
  }
}

export class WrapError extends StateError {
  constructor(issues: Issue[]) {
    const first = issues[0];
    super(first.code, first.kind, first.message, first.itemId);
    this.name = "WrapError";
    this.issues = issues;
  }
}
