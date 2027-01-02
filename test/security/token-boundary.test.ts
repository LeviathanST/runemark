import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startServer } from "../../src/server/http.ts";
import { readHumanToken } from "../../src/server/tokens.ts";
import { reserveSession } from "../../src/sessions.ts";
import { listSessionsByRun, updateAgentSession } from "../../src/store/queries.ts";

const root = resolve(import.meta.dir, "../..");

async function runCli(args: string[], env: Record<string, string>) {
  const merged: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string" && !key.startsWith("RUNEMARK_")) merged[key] = value;
  }
  Object.assign(merged, env);
  const proc = Bun.spawn(["bun", join(root, "src/cli.ts"), ...args], {
    cwd: root,
    env: merged,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return {
    exit: exitCode,
    stdout,
    stderr,
  };
}

describe("token boundary", () => {
  it("adapter CLI commands do not fall back to human.token while session capability works tokenless", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-token-cli-"));
    const dbPath = join(dir, "runemark.db");
    const tokenPath = join(dir, "human.token");
    const previous = process.env.RUNEMARK_DB;
    process.env.RUNEMARK_DB = dbPath;
    const started = startServer({ port: 0, tokenPath });
    const humanToken = readHumanToken(tokenPath)!;
    const humanHeaders = { authorization: `Bearer ${humanToken}`, "content-type": "application/json" };
    const post = async (path: string, headers: Record<string, string>, body: unknown) =>
      (await (
        await fetch(`${started.url}${path}`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        })
      ).json()) as Record<string, any>;

    try {
      const project = await post("/api/projects", humanHeaders, {
        remote: "github.com/acme/token-cli",
        rootCommit: "token-cli-root",
      });
      const draft = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "token-draft",
        task: "Draft task",
        why: "Token boundary",
      });
      const ready = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "token-ready",
        task: "Ready task",
        why: "Token boundary",
      });
      await post(`/api/briefs/${ready.brief.id}/approve`, humanHeaders, {});
      const run = await post("/api/runs", humanHeaders, { briefId: ready.brief.id, cwd: dir });

      const humanEnv = { RUNEMARK_URL: started.url, RUNEMARK_DB: dbPath };
      const list = await runCli(["brief", "list", "--json"], humanEnv);
      expect(list.exit).toBe(0);
      expect(list.stdout).toContain("token-draft");

      const pointer = await runCli(["pointer", "--brief", draft.brief.id], humanEnv);
      expect(pointer.exit).toBe(1);
      expect(pointer.stderr).toContain("No token");
      const directContext = await runCli(["context", "--run", run.run.id], humanEnv);
      expect(directContext.exit).toBe(1);
      expect(directContext.stderr).toContain("No token");

      const draftReserved = reserveSession(started.db, {
        hostRef: "opencode",
        projectId: project.project.id,
        briefId: draft.brief.id,
      });
      const attached = await runCli(
        ["session", "attach", "--key", draftReserved.sessionKey, "--session", "ses_cap_draft", "--host-ref", "opencode"],
        humanEnv,
      );
      expect(attached.exit).toBe(0);
      const context = await runCli(
        ["context", "--key", draftReserved.sessionKey, "--session", "ses_cap_draft", "--json"],
        humanEnv,
      );
      expect(context.exit).toBe(0);
      const parsedContext = JSON.parse(context.stdout) as { phase: string; parts: { label: string }[] };
      expect(parsedContext.phase).toBe("briefing");
      expect(parsedContext.parts.some((part) => part.label === "hard_rules")).toBe(true);

      const mismatch = await runCli(
        ["context", "--key", draftReserved.sessionKey, "--session", "ses_wrong"],
        humanEnv,
      );
      expect(mismatch.exit).toBe(1);
      expect(mismatch.stderr).toContain("Session id does not match");

      const runReserved = reserveSession(started.db, {
        hostRef: "opencode",
        projectId: project.project.id,
        briefId: ready.brief.id,
      });
      expect(
        (
          await runCli(
            ["session", "attach", "--key", runReserved.sessionKey, "--session", "ses_cap_run", "--host-ref", "opencode"],
            humanEnv,
          )
        ).exit,
      ).toBe(0);
      const attachedRun = await runCli(
        [
          "attach",
          "--run",
          run.run.id,
          "--session",
          "ses_cap_run",
          "--host-ref",
          "opencode",
          "--key",
          runReserved.sessionKey,
        ],
        humanEnv,
      );
      expect(attachedRun.exit).toBe(0);
      expect(listSessionsByRun(started.db, run.run.id).some((session) => session.opencodeSessionId === "ses_cap_run")).toBe(
        true,
      );
    } finally {
      started.server.stop(true);
      started.db.close();
      if (previous === undefined) delete process.env.RUNEMARK_DB;
      else process.env.RUNEMARK_DB = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accepts tokenless session capability and rejects human or unbound tool calls", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-token-http-"));
    const dbPath = join(dir, "runemark.db");
    const tokenPath = join(dir, "human.token");
    const previous = process.env.RUNEMARK_DB;
    process.env.RUNEMARK_DB = dbPath;
    const started = startServer({ port: 0, tokenPath });
    const humanToken = readHumanToken(tokenPath)!;
    const humanHeaders = { authorization: `Bearer ${humanToken}`, "content-type": "application/json" };
    const post = async (path: string, headers: Record<string, string>, body: unknown) =>
      (await (
        await fetch(`${started.url}${path}`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        })
      ).json()) as Record<string, any>;

    try {
      const project = await post("/api/projects", humanHeaders, {
        remote: "github.com/acme/token-http",
        rootCommit: "token-http-root",
      });
      const brief = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "token-http-brief",
        task: "Task",
        why: "Check token boundary",
      });
      await post(`/api/briefs/${brief.brief.id}/approve`, humanHeaders, {});
      const run = await post("/api/runs", humanHeaders, { briefId: brief.brief.id, cwd: dir });
      const otherBrief = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "token-other-brief",
        task: "Other",
        why: "Other run",
      });
      await post(`/api/briefs/${otherBrief.brief.id}/approve`, humanHeaders, {});
      const otherRun = await post("/api/runs", humanHeaders, { briefId: otherBrief.brief.id, cwd: dir });
      const machine = await post("/api/machines", humanHeaders, { label: "token-agent" });
      const agentHeaders = { authorization: `Bearer ${machine.token}`, "content-type": "application/json" };

      const reserved = await post("/api/sessions/reserve", humanHeaders, {
        hostRef: "opencode",
        projectId: project.project.id,
        briefId: brief.brief.id,
      });
      const key = reserved.sessionKey as string;
      const sessionId = "ses_cap_http";
      const jsonHeaders = { "content-type": "application/json" };

      const attach = await post("/api/sessions/attach", jsonHeaders, {
        key,
        sessionId,
        hostRef: "opencode",
      });
      expect(attach.ok).toBe(true);
      expect(attach.session.sessionId).toBe(sessionId);

      const context = await post("/api/sessions/context", jsonHeaders, { key, sessionId, runId: run.run.id });
      expect(context.ok).toBe(true);
      expect(context.phase).toBe("wrapping");

      const attachRun = await post(`/api/runs/${run.run.id}/attach`, jsonHeaders, {
        key,
        sessionId,
        hostRef: "opencode",
      });
      expect(attachRun.ok).toBe(true);
      expect(attachRun.result.attached).toBe(true);

      const wrongSession = await post("/api/sessions/context", jsonHeaders, { key, sessionId: "ses_wrong" });
      expect(wrongSession.ok).toBe(false);
      expect(wrongSession.code).toBe("session_invalid");

      const wrongRun = await post(`/api/runs/${otherRun.run.id}/attach`, jsonHeaders, {
        key,
        sessionId,
        hostRef: "opencode",
      });
      expect(wrongRun.ok).toBe(false);
      expect(wrongRun.code).toBe("binding_mismatch");

      const humanTools = await post("/api/tools/brief_list", humanHeaders, { projectId: project.project.id });
      expect(humanTools.ok).toBe(false);
      expect(humanTools.code).toBe("agent_only");
      expect(humanTools.kind).toBe("needs_user");

      const noAuthTools = await post("/api/tools/brief_list", jsonHeaders, {});
      expect(noAuthTools.ok).toBe(false);
      expect(noAuthTools.message).toBe("missing or invalid token");

      const agentApprove = await post(`/api/briefs/${brief.brief.id}/approve`, agentHeaders, {});
      expect(agentApprove.ok).toBe(false);
      expect(agentApprove.code).toBe("human_only");

      updateAgentSession(started.db, key, { lastSeenAt: "1970-01-01T00:00:00.000Z" });
      const expired = await post("/api/sessions/context", jsonHeaders, { key, sessionId });
      expect(expired.ok).toBe(false);
      expect(expired.code).toBe("session_expired");
    } finally {
      started.server.stop(true);
      started.db.close();
      if (previous === undefined) delete process.env.RUNEMARK_DB;
      else process.env.RUNEMARK_DB = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
