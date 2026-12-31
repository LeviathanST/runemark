import type { Database } from "bun:sqlite";
import { getBrief, getProject, getRun, listVerifyByBrief } from "./store/queries.ts";
import { wrapIssuesForRun } from "./state/machine.ts";
import { briefReviewState } from "./sessions.ts";
import type { Issue } from "./state/errors.ts";
import type { Brief, VerifyItem } from "./types.ts";

export type PointerPhase = "briefing" | "executing" | "waiting-human" | "wrapping" | "done";

export type PointerState = {
  phase: PointerPhase;
  text: string;
  changed?: boolean;
};

export const OPEN_VERIFY_LIMIT = 5;

function isFinal(item: VerifyItem): boolean {
  if (item.state === "đạt") return true;
  if ((item.state === "chưa-đạt" || item.state === "chưa-kiểm") && item.reason.trim().length > 0) return true;
  return false;
}

function itemLabel(item: VerifyItem): string {
  return `${item.code} ${item.state} (group: ${item.group}, itemId: ${item.id})`;
}

function lockedLabel(item: VerifyItem): string {
  return `${item.code} (itemId: ${item.id})`;
}

function issueLabel(issue: Issue, items: VerifyItem[]): string {
  const item = issue.itemId ? items.find((entry) => entry.id === issue.itemId) : undefined;
  const subject = item ? `${item.code} ` : "";
  return `${subject}${issue.code} (${issue.kind}${issue.itemId ? `, itemId: ${issue.itemId}` : ""})`;
}

function listWithLimit<T>(items: T[], limit: number, render: (item: T) => string): { text: string; more: number } {
  const shown = items.slice(0, limit).map(render);
  return { text: shown.join(", "), more: Math.max(0, items.length - limit) };
}

function briefingLines(brief: Brief): string[] {
  const lines = ["Runemark context block.", "Phase: briefing. Brief " + brief.slug + ` (briefId: ${brief.id}).`];
  const review = briefReviewState(brief);
  if (brief.status === "draft" && review) {
    lines[1] = `Phase: briefing. Brief ${brief.slug} (briefId: ${brief.id}). status: draft.`;
    lines.push(`Review state: ${review}.`);
    lines.push("Protocol: protocols/briefing.md.");
    if (review === "new") {
      lines.push("Next: complete the draft per the briefing protocol, then call brief_submit when ready.");
    } else if (review === "submitted") {
      lines.push("Waiting for human review and approval. Do not edit code or start a run.");
    } else {
      lines.push(
        "Brief changed after submission; status is draft. Tell the human to review and approve before continuing.",
      );
    }
  } else {
    lines.push(`status: ${brief.status}.`);
    lines.push("Protocol: protocols/briefing.md.");
    if (brief.status === "ready") {
      lines.push("Brief approved; wait for the human to open a run.");
    } else {
      lines.push(`Next: brief is ${brief.status}; do not act on it and ask the human how to proceed.`);
    }
  }
  lines.push("Do not edit code or start a run; only the human approves gate.");
  return lines;
}

export function pointerStateForRun(db: Database, runId: string): PointerState {
  const run = getRun(db, runId);
  if (!run) throw new Error(`run ${runId} not found`);
  const brief = getBrief(db, run.briefId);
  if (!brief) throw new Error(`brief ${run.briefId} not found`);
  const items = listVerifyByBrief(db, run.briefId);
  const snapshot = JSON.parse(run.briefSnapshot) as {
    task?: string;
    why?: string;
    context?: string;
    out?: string;
    open?: string;
    verify?: { code: string; group: string; text: string }[];
  };
  const current = JSON.stringify({
    task: brief.task,
    why: brief.why,
    context: brief.context,
    out: brief.out,
    open: brief.open,
    verify: items.map((item) => ({ code: item.code, group: item.group, text: item.text })),
  });
  const approved = JSON.stringify({
    task: snapshot.task,
    why: snapshot.why,
    context: snapshot.context,
    out: snapshot.out,
    open: snapshot.open,
    verify: snapshot.verify,
  });
  const changed = current !== approved;
  const ids = `Brief ${brief.slug} (briefId: ${brief.id}); run ${run.attempt} (runId: ${run.id})`;

  if (run.wrappedAt || run.outcome) {
    return {
      phase: "done",
      changed: false,
      text: [
        "Runemark context block.",
        `Phase: done. ${ids}. outcome: ${run.outcome ?? "closed"}.`,
        "Do not call runemark tools. Report the result to the human and stop.",
      ].join("\n"),
    };
  }

  const open = items.filter((item) => !isFinal(item));
  const waiting = items.filter((item) => item.state === "chờ-human");
  const locked = items.filter((item) => item.lockedAt && item.group === "agent");
  const actionable = open.filter((item) => !(item.group === "agent" && item.lockedAt));
  const agentOpen = actionable.filter((item) => item.group === "agent");
  const humanNeedsPresent = actionable.filter((item) => item.group === "human" && item.state === "chưa-làm");
  const orderedOpen = [...actionable.filter((item) => item.group === "agent"), ...actionable.filter((item) => item.group === "human")];
  const agentWork = items.some((item) => item.group === "agent" && !isFinal(item));
  const humanNeedsPresentAny = items.some((item) => item.group === "human" && item.state === "chưa-làm");
  let phase: PointerPhase = "executing";
  if (open.length === 0) phase = "wrapping";
  else if (!agentWork && !humanNeedsPresentAny && waiting.length > 0) phase = "waiting-human";

  const lines = ["Runemark context block.", `Phase: ${phase}. ${ids}.`];
  if (phase === "wrapping") lines.push("Protocol: protocols/wrapping.md.");
  else lines.push("Protocol: protocols/executing.md.");

  if (orderedOpen.length > 0) {
    const listed = listWithLimit(orderedOpen, OPEN_VERIFY_LIMIT, itemLabel);
    lines.push(
      `Open verify: ${listed.text}.${listed.more > 0 ? ` (+${listed.more} more; call brief_get for all open items).` : ""}`,
    );
  } else if (open.length === 0) {
    lines.push("Verify: all items final.");
  } else {
    lines.push("Open verify: none actionable; all remaining items are locked.");
  }
  if (locked.length > 0) {
    lines.push(`Locked verify: ${listWithLimit(locked, OPEN_VERIFY_LIMIT, lockedLabel).text}.`);
  }
  if (waiting.length > 0) {
    lines.push(`Waiting human: ${waiting.map((item) => lockedLabel(item)).join(", ")}.`);
  }
  if (changed) lines.push("Brief changed after gate: escalate material changes to the human before continuing.");

  if (phase === "wrapping") {
    const issues = wrapIssuesForRun(db, runId);
    if (issues.length > 0) {
      const listed = listWithLimit(issues, OPEN_VERIFY_LIMIT, (issue) => issueLabel(issue, items));
      lines.push(`Wrap issues: ${listed.text}.${listed.more > 0 ? ` (+${listed.more} more).` : ""}`);
    }
    if (issues.length === 0) {
      lines.push("Next: call wrap_request to close the run.");
    } else {
      const selfFixable = issues.filter((issue) => issue.kind === "self_fixable");
      const needsUser = issues.filter((issue) => issue.kind === "needs_user");
      if (needsUser.length === 0 && selfFixable.length > 0) {
        const labels = selfFixable.map((issue) => issueLabel(issue, items)).join(", ");
        lines.push(`Next: add evidence for ${labels}, then call wrap_request.`);
      } else if (
        needsUser.length > 0 &&
        needsUser.every((issue) => issue.code === "journal_empty") &&
        selfFixable.length === 0
      ) {
        lines.push("Next: add an agent journal entry with journal_add, or ask the human to declare the run empty.");
      } else {
        const humanLabels = needsUser.map((issue) => issueLabel(issue, items)).join(", ");
        lines.push(`Next: ask the human to resolve ${humanLabels}; do not call wrap_request again until resolved.`);
        if (selfFixable.length > 0) {
          lines.push(`Also add evidence for ${selfFixable.map((issue) => issueLabel(issue, items)).join(", ")} before wrapping.`);
        }
      }
    }
  } else if (phase === "executing") {
    if (locked.length > 0) {
      lines.push(
        `Next: ask the human to unlock ${locked.map((item) => lockedLabel(item)).join(", ")}; do not call verify_update on locked items.`,
      );
    } else if (agentOpen.length > 0) {
      const first = agentOpen[0];
      lines.push(
        `Next: work verify item ${first.code} (itemId: ${first.id}), then update it with verify_update when the result is ready. Remaining open items are listed above.`,
      );
    } else if (humanNeedsPresent.length > 0) {
      const first = humanNeedsPresent[0];
      lines.push(
        `Next: present ${first.code} (itemId: ${first.id}) with evidence as chờ-human; do not close human items yourself.`,
      );
    } else {
      lines.push("Next: continue the open verify items listed above.");
    }
  } else if (phase === "waiting-human") {
    lines.push(
      `Next: stop and ask the human to judge ${waiting.map((item) => item.code).join(", ")}; do not close human items yourself.`,
    );
  }

  return { phase, text: lines.join("\n"), changed };
}

export function pointerForRun(db: Database, runId: string): string {
  return pointerStateForRun(db, runId).text;
}

export function pointerStateForBrief(db: Database, briefId: string): PointerState {
  const brief = getBrief(db, briefId);
  if (!brief) throw new Error(`brief ${briefId} not found`);
  return { phase: "briefing", text: briefingLines(brief).join("\n") };
}

export function pointerForBrief(db: Database, briefId: string): string {
  return pointerStateForBrief(db, briefId).text;
}

export function pointerStateForProject(db: Database, projectId: string): PointerState {
  const project = getProject(db, projectId);
  if (!project) throw new Error(`project ${projectId} not found`);
  return {
    phase: "briefing",
    text: [
      "Runemark context block.",
      `Phase: briefing. Project ${project.name ?? project.id} (projectId: ${project.id}). No brief bound to this session yet.`,
      "Protocol: protocols/briefing.md.",
      `Next: read the repo and seed, then call brief_create for project "${project.id}". Call brief_submit when the brief is ready.`,
      "Do not edit code or start a run; only the human approves gate.",
    ].join("\n"),
  };
}

export function pointerForProject(db: Database, projectId: string): string {
  return pointerStateForProject(db, projectId).text;
}
