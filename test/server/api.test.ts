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

      await fetch(`${started.url}/api/briefs/${brief.brief.id}/approve`, {
        method: "POST",
        headers: human,
        body: "{}",
      });

      const verify = (await (
        await fetch(`${started.url}/api/briefs/${brief.brief.id}/verify`, {
          method: "POST",
          headers: human,
          body: JSON.stringify({ code: "V1", group: "human", text: "Human accepts" }),
        })
      ).json()) as { item: { id: string } };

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

      const agentState = await (await fetch(`${started.url}/api/state`, { headers: agent })).json();
      expect(agentState.ok).toBe(false);

      const journal = await fetch(`${started.url}/api/tools/journal_add`, {
        method: "POST",
        headers: agent,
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
        body: JSON.stringify({ to: "đạt", evidence: "Human checked" }),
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
        headers: agent,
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

      const agentMcpWrap = await post("/api/tools/wrap_request", agentHeaders, {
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
});
