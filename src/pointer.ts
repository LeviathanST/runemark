import type { Database } from "bun:sqlite";
import { getBrief, getProject, getRun, listVerifyByBrief } from "./store/queries.ts";
import type { VerifyItem } from "./types.ts";

export type PointerPhase = "briefing" | "executing" | "waiting-human" | "wrapping" | "done";

export type PointerState = {
  phase: PointerPhase;
  text: string;
  changed?: boolean;
};

function isFinal(item: VerifyItem): boolean {
  if (item.state === "đạt") return true;
  if ((item.state === "chưa-đạt" || item.state === "chưa-kiểm") && item.reason.trim().length > 0) return true;
  return false;
}

function itemList(items: VerifyItem[]): string {
  return items.map((item) => `${item.code} ${item.state} (itemId: ${item.id})`).join(", ");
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
  const agentWork = items.some((item) => item.group === "agent" && !isFinal(item));
  const humanNeedsPresent = items.some((item) => item.group === "human" && item.state === "chưa-làm");
  let phase: PointerPhase = "executing";
  if (open.length === 0) phase = "wrapping";
  else if (!agentWork && !humanNeedsPresent && waiting.length > 0) phase = "waiting-human";

  const lines = ["Runemark context block.", `Phase: ${phase}. ${ids}.`];
  if (phase === "wrapping") lines.push("Protocol: protocols/wrapping.md.");
  else lines.push("Protocol: protocols/executing.md.");
  lines.push(open.length ? `Open verify: ${itemList(open)}.` : "Verify: all items final.");
  if (waiting.length) {
    lines.push(`Waiting human: ${waiting.map((item) => `${item.code} (itemId: ${item.id})`).join(", ")}.`);
  }
  if (changed) lines.push("Brief changed after gate: escalate material changes to the human before continuing.");
  if (phase === "executing") {
    lines.push(`Next: call brief_get with briefId "${brief.id}", then run_get with runId "${run.id}". Work open verify items; journal_search before changing an existing approach.`);
  } else if (phase === "waiting-human") {
    lines.push(`Next: stop and ask the human to judge ${waiting.map((item) => item.code).join(", ")}; do not close human items yourself.`);
  } else {
    lines.push("Next: check verify items and agent journal, then call wrap_request; send needs_user issues to the human.");
  }
  return { phase, text: lines.join("\n"), changed };
}

export function pointerForRun(db: Database, runId: string): string {
  return pointerStateForRun(db, runId).text;
}

export function pointerStateForBrief(db: Database, briefId: string): PointerState {
  const brief = getBrief(db, briefId);
  if (!brief) throw new Error(`brief ${briefId} not found`);
  const lines = [
    "Runemark context block.",
    `Phase: briefing. Brief ${brief.slug} (briefId: ${brief.id}). status: ${brief.status}.`,
    "Protocol: protocols/briefing.md.",
  ];
  if (brief.status === "draft") {
    lines.push(`Next: call brief_get with briefId "${brief.id}", update the draft with brief_update if needed, then call brief_submit.`);
    lines.push("Do not edit code or start a run; only the human approves gate.");
  } else if (brief.status === "ready") {
    lines.push("Next: wait for the human to open a run with `runemark open`; do not edit code before the run opens.");
  } else {
    lines.push(`Next: brief is ${brief.status}; do not act on it and ask the human how to proceed.`);
  }
  return { phase: "briefing", text: lines.join("\n") };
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
      `Phase: briefing. Project ${project.name ?? project.id} (projectId: ${project.id}).`,
      "Protocol: protocols/briefing.md.",
      `Next: read the repo and seed, then call brief_create with projectId "${project.id}" and call brief_submit.`,
      "Do not edit code or start a run; only the human approves gate.",
    ].join("\n"),
  };
}

export function pointerForProject(db: Database, projectId: string): string {
  return pointerStateForProject(db, projectId).text;
}
