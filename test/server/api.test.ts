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
});
