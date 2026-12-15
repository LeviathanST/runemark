export type IssueKind = "self_fixable" | "needs_user";

export type Issue = {
  code: string;
  kind: IssueKind;
  message: string;
  itemId?: string;
};

export class StateError extends Error {
  code: string;
  kind: IssueKind;
  itemId?: string;
  issues: Issue[];

  constructor(code: string, kind: IssueKind, message: string, itemId?: string) {
    super(message);
    this.name = "StateError";
    this.code = code;
    this.kind = kind;
    this.itemId = itemId;
    this.issues = [{ code, kind, message, itemId }];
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
