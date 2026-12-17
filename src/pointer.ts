import type { Database } from "bun:sqlite";
import { getBrief, getRun, listVerifyByBrief } from "./store/queries.ts";

export function pointerForRun(db: Database, runId: string): string {
  const run = getRun(db, runId);
  if (!run) throw new Error(`run ${runId} not found`);
  const brief = getBrief(db, run.briefId);
  if (!brief) throw new Error(`brief ${run.briefId} not found`);
  const items = listVerifyByBrief(db, run.briefId);
  const open = items.filter((item) => item.state !== "đạt" && item.state !== "chưa-kiểm");
  const waiting = items.filter((item) => item.state === "chờ-human");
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
  const parts = [`Brief ${brief.slug} ready, run ${run.attempt} open`, `${open.length} verify open`];
  if (waiting.length) parts.push(`${waiting.map((item) => item.code).join(", ")} chờ human`);
  if (current !== approved) parts.push("brief changed after gate, escalate material changes");
  return parts.join("; ");
}
