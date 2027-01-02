import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../../src/server/http.ts";
import { readHumanToken } from "../../src/server/tokens.ts";

describe("http api", () => {
  it("serves the panel and enforces token roles across gate, verify and wrap", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-api-"));
    const dbPath = join(dir, "runemark.db");
    const tokenPath = join(dir, "human.token");
    const previous = process.env.RUNEMARK_DB;
    process.env.RUNEMARK_DB = dbPath;
    const started = startServer({ port: 0, tokenPath });
    const humanToken = readHumanToken(tokenPath)!;
    const human = { authorization: `Bearer ${humanToken}`, "content-type": "application/json" };

    try {
      const health = await fetch(`${started.url}/api/health`);
      expect(health.status).toBe(200);

      const page = await (await fetch(`${started.url}/`)).text();
      expect(page).toContain("runemark");

      const unauth = await fetch(`${started.url}/api/state`);
      expect(unauth.status).toBe(401);

      const project = (await (
        await fetch(`${started.url}/api/projects`, {
          method: "POST",
          headers: human,
          body: JSON.stringify({ remote: "github.com/test/api", rootCommit: "api-root" }),
        })
      ).json()) as { project: { id: string } };

      const brief = (await (
        await fetch(`${started.url}/api/briefs`, {
          method: "POST",
          headers: human,
          body: JSON.stringify({
            projectId: project.project.id,
            slug: "api",
            task: "API test",
            why: "Prove routes",
          }),
        })
      ).json()) as { brief: { id: string } };

      const verify = (await (
        await fetch(`${started.url}/api/briefs/${brief.brief.id}/verify`, {
          method: "POST",
          headers: human,
          body: JSON.stringify({
            code: "V1",
            group: "human",
            text: "Human accepts",
            reason: "initial verify item",
          }),
        })
      ).json()) as { item: { id: string } };

      await fetch(`${started.url}/api/briefs/${brief.brief.id}/approve`, {
        method: "POST",
        headers: human,
        body: "{}",
      });

      const run = (await (
        await fetch(`${started.url}/api/runs`, {
          method: "POST",
          headers: human,
          body: JSON.stringify({ briefId: brief.brief.id, cwd: dir }),
        })
      ).json()) as { run: { id: string } };

      const machine = (await (
        await fetch(`${started.url}/api/machines`, {
          method: "POST",
          headers: human,
          body: JSON.stringify({ label: "test-agent" }),
        })
      ).json()) as { token: string };
      const agent = { authorization: `Bearer ${machine.token}`, "content-type": "application/json" };
      const boundRunHeaders = {
        ...agent,
        "x-runemark-project-id": project.project.id,
        "x-runemark-brief-id": brief.brief.id,
        "x-runemark-run-id": run.run.id,
        "x-runemark-phase": "run",
      };
      const boundBriefingHeaders = {
        ...agent,
        "x-runemark-project-id": project.project.id,
        "x-runemark-phase": "briefing",
      };

      const agentState = await (await fetch(`${started.url}/api/state`, { headers: agent })).json();
      expect(agentState.ok).toBe(false);

      const journal = await fetch(`${started.url}/api/tools/journal_add`, {
        method: "POST",
        headers: boundRunHeaders,
        body: JSON.stringify({
          briefId: brief.brief.id,
          runId: run.run.id,
          type: "decision",
          refs: [],
          decision: "Use HTTP",
          why: "Single writer",
          rejected: "Direct DB",
        }),
      });
      expect((await journal.json()).ok).toBe(true);

      const verifyUpdate = await fetch(`${started.url}/api/verify/${verify.item.id}`, {
        method: "POST",
        headers: human,
        body: JSON.stringify({ to: "đạt", evidence: "Human checked", reason: "human reviewed" }),
      });
      expect((await verifyUpdate.json()).ok).toBe(true);

      const wrap = await fetch(`${started.url}/api/runs/${run.run.id}/wrap`, {
        method: "POST",
        headers: human,
        body: JSON.stringify({ declareEmpty: false }),
      });
      const wrapped = (await wrap.json()) as { ok: boolean; run: { outcome: string } };
      expect(wrapped.ok).toBe(true);
      expect(wrapped.run.outcome).toBe("wrapped");

      const list = await fetch(`${started.url}/api/tools/brief_list`, {
        method: "POST",
        headers: boundBriefingHeaders,
        body: "{}",
      });
      expect((await list.json()).ok).toBe(true);
    } finally {
      started.server.stop(true);
      started.db.close();
      if (previous === undefined) delete process.env.RUNEMARK_DB;
      else process.env.RUNEMARK_DB = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("AC-9 keeps declareEmpty human-only and exposes human unlock", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-api-contract-"));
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
        remote: "github.com/test/contract",
        rootCommit: "contract-root",
      });
      const brief = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "contract",
        task: "Contract test",
        why: "Verify lock",
      });
      const verify = await post(`/api/briefs/${brief.brief.id}/verify`, humanHeaders, {
        code: "V1",
        group: "agent",
        text: "Agent check",
        reason: "contract check",
      });
      await post(`/api/briefs/${brief.brief.id}/approve`, humanHeaders, {});
      const run = await post("/api/runs", humanHeaders, { briefId: brief.brief.id, cwd: dir });
      const machine = await post("/api/machines", humanHeaders, { label: "contract-agent" });
      const agentHeaders = { authorization: `Bearer ${machine.token}`, "content-type": "application/json" };

      const badDeclare = await post(`/api/runs/${run.run.id}/wrap`, agentHeaders, { declareEmpty: true });
      expect(badDeclare.ok).toBe(false);
      expect(badDeclare.code).toBe("human_only");

      const rejectedWrap = await post(`/api/runs/${run.run.id}/wrap`, agentHeaders, { declareEmpty: false });
      expect(rejectedWrap.ok).toBe(false);
      expect(rejectedWrap.issues.some((issue: any) => issue.code === "verify_unfinished")).toBe(true);

      const lockedUpdate = await post(`/api/verify/${verify.item.id}`, agentHeaders, {
        to: "đạt",
        evidence: "test green",
      });
      expect(lockedUpdate.ok).toBe(false);
      expect(lockedUpdate.code).toBe("verify_locked");

      const agentUnlock = await post(`/api/verify/${verify.item.id}/unlock`, agentHeaders, {
        reason: "let me retry",
      });
      expect(agentUnlock.ok).toBe(false);
      expect(agentUnlock.code).toBe("human_only");
      expect(agentUnlock.message).toContain("deliberate human-only barrier");

      const unlocked = await post(`/api/verify/${verify.item.id}/unlock`, humanHeaders, {
        reason: "retry is allowed",
      });
      expect(unlocked.ok).toBe(true);
      expect(unlocked.item.lockedAt).toBeNull();

      const updated = await post(`/api/verify/${verify.item.id}`, agentHeaders, {
        to: "đạt",
        evidence: "test green",
      });
      expect(updated.ok).toBe(true);
      expect(updated.item.state).toBe("đạt");

      const emptyBrief = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "empty-contract",
        task: "Empty journal",
        why: "Verify human declareEmpty",
      });
      await post(`/api/briefs/${emptyBrief.brief.id}/approve`, humanHeaders, {});
      const emptyRun = await post("/api/runs", humanHeaders, { briefId: emptyBrief.brief.id, cwd: dir });
      const emptyBoundHeaders = {
        ...agentHeaders,
        "x-runemark-project-id": project.project.id,
        "x-runemark-brief-id": emptyBrief.brief.id,
        "x-runemark-run-id": emptyRun.run.id,
        "x-runemark-phase": "run",
      };

      const agentMcpWrap = await post("/api/tools/wrap_request", emptyBoundHeaders, {
        runId: emptyRun.run.id,
        declareEmpty: true,
      });
      expect(agentMcpWrap.ok).toBe(true);
      expect(agentMcpWrap.result.ok).toBe(false);
      expect(agentMcpWrap.result.code).toBe("journal_empty");
      expect(agentMcpWrap.result.message.length).toBeGreaterThan(0);

      const humanEmpty = await post(`/api/runs/${emptyRun.run.id}/wrap`, humanHeaders, { declareEmpty: true });
      expect(humanEmpty.ok).toBe(true);
      expect(humanEmpty.run.outcome).toBe("wrapped");
    } finally {
      started.server.stop(true);
      started.db.close();
      if (previous === undefined) delete process.env.RUNEMARK_DB;
      else process.env.RUNEMARK_DB = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("AC-2 and AC-5 expose project names and require reasons on panel edit routes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-api-panel-"));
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
      const derived = await post("/api/projects", humanHeaders, { remote: "github.com/test/named" });
      expect(derived.project.name).toBe("named");
      const explicit = await post("/api/projects", humanHeaders, {
        remote: "local:/tmp/opencode/demo",
        name: "Demo",
      });
      expect(explicit.project.name).toBe("Demo");
      const projects = (await (
        await fetch(`${started.url}/api/projects`, { headers: humanHeaders })
      ).json()) as { projects: { name: string }[] };
      expect(projects.projects.map((project) => project.name)).toContain("named");
      expect(projects.projects.map((project) => project.name)).toContain("Demo");

      const brief = await post("/api/briefs", humanHeaders, {
        projectId: derived.project.id,
        slug: "panel-api",
        task: "Panel API",
        why: "Check edit routes",
      });
      const briefEditMissing = await post(`/api/briefs/${brief.brief.id}/edit`, humanHeaders, {
        task: "changed",
      });
      expect(briefEditMissing.ok).toBe(false);
      expect(briefEditMissing.code).toBe("reason_required");
      const briefEdit = await post(`/api/briefs/${brief.brief.id}/edit`, humanHeaders, {
        task: "changed",
        reason: "clarify brief",
      });
      expect(briefEdit.ok).toBe(true);
      expect(briefEdit.brief.task).toBe("changed");

      const addMissing = await post(`/api/briefs/${brief.brief.id}/verify`, humanHeaders, {
        code: "V1",
        group: "agent",
        text: "check",
      });
      expect(addMissing.ok).toBe(false);
      expect(addMissing.code).toBe("reason_required");
      const added = await post(`/api/briefs/${brief.brief.id}/verify`, humanHeaders, {
        code: "V1",
        group: "agent",
        text: "check",
        reason: "add check",
      });
      expect(added.ok).toBe(true);

      const machine = await post("/api/machines", humanHeaders, { label: "panel-agent" });
      const agentHeaders = { authorization: `Bearer ${machine.token}`, "content-type": "application/json" };
      const agentEdit = await post(`/api/verify/${added.item.id}/edit`, agentHeaders, {
        text: "changed",
        reason: "agent cannot",
      });
      expect(agentEdit.ok).toBe(false);
      expect(agentEdit.code).toBe("human_only");
      expect(agentEdit.message).toContain("deliberate human-only barrier");

      const editMissing = await post(`/api/verify/${added.item.id}/edit`, humanHeaders, {
        text: "changed",
      });
      expect(editMissing.ok).toBe(false);
      expect(editMissing.code).toBe("reason_required");
      const editDefinition = await post(`/api/verify/${added.item.id}/edit`, humanHeaders, {
        text: "changed",
        reason: "clarify verify",
      });
      expect(editDefinition.ok).toBe(true);
      expect(editDefinition.item.text).toBe("changed");

      const deleted = (await (
        await fetch(`${started.url}/api/verify/${added.item.id}`, {
          method: "DELETE",
          headers: humanHeaders,
          body: JSON.stringify({ reason: "remove verify" }),
        })
      ).json()) as Record<string, any>;
      expect(deleted.ok).toBe(true);
    } finally {
      started.server.stop(true);
      started.db.close();
      if (previous === undefined) delete process.env.RUNEMARK_DB;
      else process.env.RUNEMARK_DB = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("AC-15 marks a brief done only through the human route after all runs wrapped", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-api-done-"));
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
      const project = await post("/api/projects", humanHeaders, { remote: "github.com/test/done" });
      const brief = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "done-api",
        task: "Done API",
        why: "Check done route",
      });
      await post(`/api/briefs/${brief.brief.id}/approve`, humanHeaders, {});
      const run = await post("/api/runs", humanHeaders, { briefId: brief.brief.id, cwd: dir });
      const machine = await post("/api/machines", humanHeaders, { label: "done-agent" });
      const agentHeaders = { authorization: `Bearer ${machine.token}`, "content-type": "application/json" };

      const early = await post(`/api/briefs/${brief.brief.id}/done`, humanHeaders, {});
      expect(early.ok).toBe(false);
      expect(early.code).toBe("brief_runs_not_wrapped");

      await post(`/api/runs/${run.run.id}/wrap`, humanHeaders, { declareEmpty: true });
      const agentDone = await post(`/api/briefs/${brief.brief.id}/done`, agentHeaders, {});
      expect(agentDone.ok).toBe(false);
      expect(agentDone.code).toBe("human_only");

      const done = await post(`/api/briefs/${brief.brief.id}/done`, humanHeaders, {});
      expect(done.ok).toBe(true);
      expect(done.brief.status).toBe("done");

      const repeat = await post(`/api/briefs/${brief.brief.id}/done`, humanHeaders, {});
      expect(repeat.ok).toBe(false);
      expect(repeat.code).toBe("brief_not_ready");
    } finally {
      started.server.stop(true);
      started.db.close();
      if (previous === undefined) delete process.env.RUNEMARK_DB;
      else process.env.RUNEMARK_DB = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("AC-16 lets the human edit a locked verify item directly and overwrite a final state", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-api-human-verify-"));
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
      const project = await post("/api/projects", humanHeaders, { remote: "github.com/test/human-verify" });
      const brief = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "human-verify",
        task: "Human verify",
        why: "Check locked edit",
      });
      const item = (
        await post(`/api/briefs/${brief.brief.id}/verify`, humanHeaders, {
          code: "V1",
          group: "agent",
          text: "Agent check",
          reason: "seed",
        })
      ).item;
      await post(`/api/briefs/${brief.brief.id}/approve`, humanHeaders, {});
      const run = await post("/api/runs", humanHeaders, { briefId: brief.brief.id, cwd: dir });
      const machine = await post("/api/machines", humanHeaders, { label: "human-verify-agent" });
      const agentHeaders = { authorization: `Bearer ${machine.token}`, "content-type": "application/json" };
      await post(`/api/runs/${run.run.id}/wrap`, agentHeaders, { declareEmpty: false });

      const lockedStaffOnly = await post(`/api/verify/${item.id}`, agentHeaders, {
        to: "đạt",
        evidence: "agent tries",
      });
      expect(lockedStaffOnly.ok).toBe(false);
      expect(lockedStaffOnly.code).toBe("verify_locked");

      const humanInconclusive = await post(`/api/verify/${item.id}`, humanHeaders, {
        to: "chưa-kiểm",
        reason: "human takes over",
      });
      expect(humanInconclusive.ok).toBe(true);
      expect(humanInconclusive.item.state).toBe("chưa-kiểm");
      expect(humanInconclusive.item.lockedAt).toBeNull();

      const humanPassed = await post(`/api/verify/${item.id}`, humanHeaders, {
        to: "đạt",
        evidence: "human rerun green",
      });
      expect(humanPassed.ok).toBe(true);
      expect(humanPassed.item.state).toBe("đạt");
      expect(humanPassed.item.evidence).toBe("human rerun green");

      const humanSame = await post(`/api/verify/${item.id}`, humanHeaders, {
        to: "đạt",
        evidence: "updated evidence",
        reason: "fix evidence",
      });
      expect(humanSame.ok).toBe(true);
      expect(humanSame.item.state).toBe("đạt");
      expect(humanSame.item.evidence).toBe("updated evidence");
    } finally {
      started.server.stop(true);
      started.db.close();
      if (previous === undefined) delete process.env.RUNEMARK_DB;
      else process.env.RUNEMARK_DB = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("AC-5 rejects agent POST /api/runs and drops run_start from the MCP surface", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-api-open-"));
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
      const project = await post("/api/projects", humanHeaders, { remote: "github.com/test/open" });
      const brief = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "open-api",
        task: "Open API",
        why: "Check run start authorization",
      });
      await post(`/api/briefs/${brief.brief.id}/approve`, humanHeaders, {});
      const machine = await post("/api/machines", humanHeaders, { label: "open-agent" });
      const agentHeaders = { authorization: `Bearer ${machine.token}`, "content-type": "application/json" };

      const agentRun = await post("/api/runs", agentHeaders, { briefId: brief.brief.id, cwd: dir });
      expect(agentRun.ok).toBe(false);
      expect(agentRun.code).toBe("human_only");
      expect(agentRun.kind).toBe("needs_user");
      expect(agentRun.message).toContain(`runemark open --brief ${brief.brief.id}`);

      const agentToolResponse = await fetch(`${started.url}/api/tools/run_start`, {
        method: "POST",
        headers: agentHeaders,
        body: JSON.stringify({ briefId: brief.brief.id }),
      });
      expect(agentToolResponse.status).toBe(404);
      expect(await agentToolResponse.json()).toEqual({ ok: false, message: "unknown tool run_start" });

      const humanRun = await post("/api/runs", humanHeaders, { briefId: brief.brief.id, cwd: dir });
      expect(humanRun.ok).toBe(true);
      expect(humanRun.run.attempt).toBe(1);
    } finally {
      started.server.stop(true);
      started.db.close();
      if (previous === undefined) delete process.env.RUNEMARK_DB;
      else process.env.RUNEMARK_DB = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("AC-2, AC-4, AC-5 and AC-7 serve comment sessions, events, mentions and keep approve open", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-api-comments-"));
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
      const project = await post("/api/projects", humanHeaders, { remote: "github.com/test/comments" });
      const created = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "comments-api",
        task: "Comment API",
        why: "Check comments",
      });
      const briefId = created.brief.id;

      const session = await post(`/api/briefs/${briefId}/comment-sessions`, humanHeaders, {
        field: "task",
        title: "First topic",
        quote: "Comment",
        body: "Clarify this",
      });
      expect(session.ok).toBe(true);
      expect(session.session.status).toBe("open");
      expect(session.session.comments.length).toBe(1);
      expect(session.session.events.map((event: any) => event.type)).toEqual(["created"]);
      const sessionId = session.session.id;

      const state = (await (
        await fetch(`${started.url}/api/state`, { headers: humanHeaders })
      ).json()) as Record<string, any>;
      expect(state.briefs.find((brief: any) => brief.id === briefId).openSessions).toBe(1);

      const detail = (await (
        await fetch(`${started.url}/api/briefs/${briefId}`, { headers: humanHeaders })
      ).json()) as Record<string, any>;
      expect(detail.commentSessions.length).toBe(1);
      expect(detail.commentSessions[0].comments[0].quoteStale).toBe(false);

      const secondParams = await post(`/api/briefs/${briefId}/comment-sessions`, humanHeaders, {
        field: "why",
        title: "Second topic",
        body: "Another issue",
      });
      const secondId = secondParams.session.id;

      const comment = await post(`/api/comment-sessions/${sessionId}/comments`, humanHeaders, {
        body: "Reply here",
        mentions: [{ kind: "comment", id: session.session.comments[0].id }, { kind: "session", id: secondId }],
      });
      expect(comment.ok).toBe(true);
      expect(session.session.comments[0].quoteSource).toEqual({ kind: "field", field: "task" });
      expect(detail.commentSessions[0].comments[0].quoteSource).toEqual({ kind: "field", field: "task" });
      expect(comment.comment.quoteSource).toBeNull();
      expect(comment.comment.mentions).toEqual([
        { kind: "comment", id: session.session.comments[0].id },
        { kind: "session", id: secondId },
      ]);

      const approved = await post(`/api/briefs/${briefId}/approve`, humanHeaders, {});
      expect(approved.ok).toBe(true);
      expect(approved.brief.status).toBe("ready");

      const machine = await post("/api/machines", humanHeaders, { label: "comments-agent" });
      const agentHeaders = {
        authorization: `Bearer ${machine.token}`,
        "content-type": "application/json",
        "x-runemark-project-id": project.project.id,
        "x-runemark-brief-id": briefId,
        "x-runemark-phase": "briefing",
      };
      const agentList = await post("/api/tools/brief_comment_list", agentHeaders, { briefId });
      expect(agentList.ok).toBe(true);
      expect(agentList.result.length).toBe(2);

      const agentCreate = await post("/api/tools/brief_comment_create", agentHeaders, {
        briefId,
        field: "context",
        title: "Agent topic",
        body: "Agent note",
      });
      expect(agentCreate.ok).toBe(true);
      expect(agentCreate.result.session.comments[0].origin).toBe("agent");

      const agentAdd = await post("/api/tools/brief_comment_add", agentHeaders, {
        sessionId,
        body: "Agent follow up",
      });
      expect(agentAdd.ok).toBe(true);
      expect(agentAdd.result.origin).toBe("agent");

      const agentClose = await post(`/api/comment-sessions/${secondId}/close`, agentHeaders, {});
      expect(agentClose.ok).toBe(false);
      expect(agentClose.code).toBe("human_only");

      const closed = await post(`/api/comment-sessions/${secondId}/close`, humanHeaders, {});
      expect(closed.ok).toBe(true);
      expect(closed.session.status).toBe("closed");
      expect(closed.session.events.map((event: any) => event.type)).toEqual(["created", "closed"]);

      const closedAdd = await post(`/api/comment-sessions/${secondId}/comments`, humanHeaders, { body: "late" });
      expect(closedAdd.ok).toBe(false);
      expect(closedAdd.code).toBe("session_closed");

      const reopened = await post(`/api/comment-sessions/${secondId}/reopen`, humanHeaders, {});
      expect(reopened.ok).toBe(true);
      expect(reopened.session.status).toBe("open");
      expect(reopened.session.events.map((event: any) => event.type)).toEqual([
        "created",
        "closed",
        "reopened",
      ]);

      const missing = await post(`/api/briefs/${briefId}/comment-sessions`, humanHeaders, {
        title: "no target",
        body: "no target",
      });
      expect(missing.ok).toBe(false);
      expect(missing.code).toBe("comment_target_invalid");
    } finally {
      started.server.stop(true);
      started.db.close();
      if (previous === undefined) delete process.env.RUNEMARK_DB;
      else process.env.RUNEMARK_DB = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
