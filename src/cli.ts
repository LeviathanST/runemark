#!/usr/bin/env bun
import { openRuntime } from "./runtime.ts";
import {
  createBrief,
  createProject,
  createVerifyItem,
  getBrief,
  getRun,
  listBriefs,
  listJournalByBrief,
  listJournalByRun,
  listRunsByBrief,
  listSessionsByRun,
  listVerifyByBrief,
  recordAnchors,
  addJournal,
} from "./store/queries.ts";
import {
  approveBrief,
  attachSessionToRun,
  deleteBrief,
  dropBrief,
  startRun,
  transitionVerify,
  wrapRun,
} from "./state/machine.ts";
import { StateError } from "./state/errors.ts";
import type { Actor, VerifyState } from "./types.ts";

const db = openRuntime();
const human: Actor = { kind: "human", id: "cli" };

function fail(error: unknown): never {
  if (error instanceof StateError) {
    console.error(JSON.stringify({ ok: false, code: error.code, kind: error.kind, message: error.message, issues: error.issues }, null, 2));
  } else {
    console.error(JSON.stringify({ ok: false, message: error instanceof Error ? error.message : String(error) }, null, 2));
  }
  process.exit(1);
}

function out(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

function flags(args: string[]): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = args[index + 1];
    if (next && !next.startsWith("--")) {
      result[key] = next;
      index += 1;
    } else {
      result[key] = true;
    }
  }
  return result;
}

function pointer(runId: string): string {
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
  const parts = [
    `Brief ${brief.slug} ready, run ${run.attempt} open`,
    `${open.length} verify open`,
  ];
  if (waiting.length) parts.push(`${waiting.map((item) => item.code).join(", ")} chờ human`);
  if (current !== approved) parts.push("brief changed after gate, escalate material changes");
  return parts.join("; ");
}

function main(): void {
  const [command, sub, ...rest] = process.argv.slice(2);
  const options = flags(rest);

  if (command === "project" && sub === "create") {
    out(createProject(db, { remote: String(options.remote), rootCommit: String(options.root ?? "") }));
    return;
  }

  if (command === "brief" && sub === "list") {
    out(listBriefs(db, options.project as string | undefined));
    return;
  }

  if (command === "brief" && sub === "show") {
    const brief = getBrief(db, rest[0]);
    if (!brief) throw new Error(`brief ${rest[0]} not found`);
    out({
      brief,
      verify: listVerifyByBrief(db, brief.id),
      runs: listRunsByBrief(db, brief.id),
      journal: listJournalByBrief(db, brief.id),
    });
    return;
  }

  if (command === "brief" && sub === "create") {
    out(
      createBrief(db, {
        projectId: String(options.project),
        slug: String(options.slug),
        task: String(options.task),
        why: String(options.why),
        context: options.context as string | undefined,
        out: options.out as string | undefined,
        open: options.open as string | undefined,
      }),
    );
    return;
  }

  if (command === "brief" && sub === "approve") {
    out(approveBrief(db, rest[0], human));
    return;
  }

  if (command === "brief" && sub === "drop") {
    out(dropBrief(db, rest[0], human));
    return;
  }

  if (command === "brief" && sub === "delete") {
    deleteBrief(db, rest[0], human);
    out({ ok: true });
    return;
  }

  if (command === "run" && sub === "start") {
    out(
      startRun(db, rest[0], human, {
        cwd: options.cwd as string | undefined,
        branch: options.branch as string | undefined,
        host: options.host as string | undefined,
      }),
    );
    return;
  }

  if (command === "run" && sub === "get") {
    const run = getRun(db, rest[0]);
    if (!run) throw new Error(`run ${rest[0]} not found`);
    out({ run, sessions: listSessionsByRun(db, run.id) });
    return;
  }

  if (command === "run" && sub === "list") {
    out(listRunsByBrief(db, rest[0]));
    return;
  }

  if (command === "verify" && sub === "add") {
    out(
      createVerifyItem(db, {
        briefId: rest[0],
        code: rest[1],
        group: rest[2] as "agent" | "human",
        text: rest.slice(3).join(" "),
      }),
    );
    return;
  }

  if (command === "verify") {
    const state = rest[0] as VerifyState;
    out(
      transitionVerify(
        db,
        sub,
        state,
        { evidence: options.evidence as string | undefined, reason: options.reason as string | undefined },
        human,
      ),
    );
    return;
  }

  if (command === "wrap") {
    try {
      out(wrapRun(db, sub, human, { declareEmpty: Boolean(options["declare-empty"]) }));
    } catch (error) {
      if (error instanceof StateError) {
        out({ ok: false, code: error.code, kind: error.kind, issues: error.issues });
        process.exit(1);
      }
      throw error;
    }
    return;
  }

  if (command === "log") {
    out(listJournalByRun(db, sub));
    return;
  }

  if (command === "attach") {
    const attachOptions = flags(process.argv.slice(2));
    out(
      attachSessionToRun(
        db,
        String(attachOptions.run),
        String(attachOptions.session),
        String(attachOptions["host-ref"] ?? ""),
      ),
    );
    return;
  }

  if (command === "pointer") {
    const pointerOptions = flags(process.argv.slice(2));
    console.log(pointer(String(pointerOptions.run)));
    return;
  }

  if (command === "journal" && sub === "add") {
    const entry = addJournal(db, {
      briefId: String(options.brief),
      runId: (options.run as string | undefined) ?? null,
      type: String(options.type) as never,
      origin: "human",
      refs: options.refs ? String(options.refs).split(",") : [],
      decision: String(options.decision ?? ""),
      why: String(options.why ?? ""),
      rejected: String(options.rejected ?? ""),
      evidence: String(options.evidence ?? ""),
    });
    const run = entry.runId ? getRun(db, entry.runId) : null;
    recordAnchors(db, entry.id, entry.refs, run?.cwd || process.cwd());
    out(entry);
    return;
  }

  throw new Error(`unknown command: ${process.argv.slice(2).join(" ")}`);
}

try {
  main();
} catch (error) {
  fail(error);
}
