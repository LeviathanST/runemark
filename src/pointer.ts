import type { Database } from "bun:sqlite";
import { getBrief, getRun, listVerifyByBrief } from "./store/queries.ts";
import type { VerifyItem } from "./types.ts";

function isFinal(item: VerifyItem): boolean {
  if (item.state === "đạt") return true;
  if ((item.state === "chưa-đạt" || item.state === "chưa-kiểm") && item.reason.trim().length > 0) return true;
  return false;
}

function itemList(items: VerifyItem[]): string {
  return items.map((item) => `${item.code} ${item.state}`).join(", ");
}

export function pointerForRun(db: Database, runId: string): string {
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
    return [
      "Runemark context block.",
      `Phase: done. ${ids}. outcome: ${run.outcome ?? "closed"}.`,
      "Do not call runemark tools. Report the result to the human and stop.",
    ].join("\n");
  }

  const open = items.filter((item) => !isFinal(item));
  const waiting = items.filter((item) => item.state === "chờ-human");
  const agentWork = items.some((item) => item.group === "agent" && !isFinal(item));
  const humanNeedsPresent = items.some((item) => item.group === "human" && item.state === "chưa-làm");
  let phase = "executing";
  if (open.length === 0) phase = "wrapping";
  else if (!agentWork && !humanNeedsPresent && waiting.length > 0) phase = "waiting-human";

  const lines = ["Runemark context block.", `Phase: ${phase}. ${ids}.`];
  if (phase === "wrapping") lines.push("Load skill work, protocol protocols/wrapping.md.");
  else lines.push("Load skill work, protocol protocols/executing.md.");
  lines.push(open.length ? `Open verify: ${itemList(open)}.` : "Verify: all items final.");
  if (waiting.length) lines.push(`Waiting human: ${waiting.map((item) => item.code).join(", ")}.`);
  if (changed) lines.push("Brief changed after gate: escalate material changes to the human before continuing.");
  if (phase === "executing") {
    lines.push(`Next: call brief_get with briefId "${brief.id}", then run_get with runId "${run.id}". Work open verify items; journal_search before changing an existing approach.`);
  } else if (phase === "waiting-human") {
    lines.push(`Next: stop and ask the human to judge ${waiting.map((item) => item.code).join(", ")}; do not close human items yourself.`);
  } else {
    lines.push("Next: check verify items and agent journal, then call wrap_request; send needs_user issues to the human.");
  }
  return lines.join("\n");
}
