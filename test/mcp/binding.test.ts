import { describe, expect, it } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createInterface } from "node:readline";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startServer } from "../../src/server/http.ts";
import { readHumanToken } from "../../src/server/tokens.ts";
import { openStore } from "../../src/store/db.ts";
import {
  createAgentSession,
  createBrief,
  createProject,
  createVerifyItem,
  getBrief,
  getVerifyItem,
  listBriefs,
  listJournalByRun,
  updateAgentSession,
} from "../../src/store/queries.ts";
import { approveBrief, startRun } from "../../src/state/machine.ts";
import { StateError } from "../../src/state/errors.ts";
import { callTool } from "../../src/mcp/tools.ts";
import {
  BINDING_HEADERS,
  OPENCODE_SESSION_META_KEY,
  extractHostSessionId,
  parseEnvBindingScope,
  type BindingScope,
} from "../../src/mcp/scope.ts";
import { agent, human } from "../helpers.ts";

function expectStateError(fn: () => unknown): StateError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(StateError);
    return error as StateError;
  }
  throw new Error("expected StateError");
}

function seedBrief(db: ReturnType<typeof openStore>, projectId: string, slug: string, task = "Task", why = "Why") {
  return createBrief(db, { projectId, slug, task, why });
}

function readyBriefWithRun(
  db: ReturnType<typeof openStore>,
  projectId: string,
  slug: string,
  verifyGroup: "agent" | "human" = "agent",
) {
  const brief = seedBrief(db, projectId, slug, `Task ${slug}`, `Why ${slug}`);
  const verify = createVerifyItem(db, {
    briefId: brief.id,
    code: "V1",
    group: verifyGroup,
    text: `Check ${slug}`,
  });
  approveBrief(db, brief.id, human);
  const run = startRun(db, brief.id, human);
  return { brief: getBrief(db, brief.id)!, verify, run };
}

function scope(overrides: Partial<BindingScope> & Pick<BindingScope, "projectId" | "phase">): BindingScope {
  return {
    briefId: null,
    runId: null,
    source: "env",
    ...overrides,
  };
}

describe("mcp binding scope", () => {
  it("parses env scope and extracts OpenCode session metadata", () => {
    expect(parseEnvBindingScope({})).toEqual({ scope: null, error: null });
    expect(parseEnvBindingScope({ RUNEMARK_BRIEF_ID: "brief-1" }).error).toContain("RUNEMARK_PROJECT_ID");
    expect(parseEnvBindingScope({ RUNEMARK_PROJECT_ID: "project-1" })).toMatchObject({
      scope: { projectId: "project-1", briefId: null, runId: null, phase: "briefing", source: "env" },
      error: null,
    });
    expect(
      parseEnvBindingScope({
        RUNEMARK_PROJECT_ID: "project-1",
        RUNEMARK_BRIEF_ID: "brief-1",
        RUNEMARK_RUN_ID: "run-1",
        RUNEMARK_PHASE: "run",
      }),
    ).toMatchObject({
      scope: { projectId: "project-1", briefId: "brief-1", runId: "run-1", phase: "run" },
      error: null,
    });
    expect(
      parseEnvBindingScope({
        RUNEMARK_PROJECT_ID: "project-1",
        RUNEMARK_RUN_ID: "run-1",
        RUNEMARK_PHASE: "briefing",
      }).error,
    ).toContain("not allowed in briefing scope");
    expect(parseEnvBindingScope({ RUNEMARK_PROJECT_ID: "project-1", RUNEMARK_PHASE: "other" }).error).toContain(
      "RUNEMARK_PHASE",
    );
    expect(
      extractHostSessionId({ _meta: { [OPENCODE_SESSION_META_KEY]: " ses_abc " } }),
    ).toBe("ses_abc");
    expect(extractHostSessionId({ _meta: {} })).toBeNull();
    expect(extractHostSessionId({})).toBeNull();
  });

  it("rejects calls without binding scope and leaves state unchanged", () => {
    const db = openStore();
    const project = createProject(db, { remote: "github.com/acme/scope-missing", rootCommit: "root-m" });
    const draft = seedBrief(db, project.id, "missing");
    const error = expectStateError(() => callTool(db, agent, "brief_submit", { briefId: draft.id }, null));
    expect(error.code).toBe("binding_missing");
    expect(error.kind).toBe("needs_user");
    expect(error.message).toContain("runemark open");
    expect(getBrief(db, draft.id)?.submittedAt).toBeNull();
  });

  it("briefing scope allows only bound brief work and rejects run tools", () => {
    const db = openStore();
    const projectA = createProject(db, { remote: "github.com/acme/briefing-a", rootCommit: "root-a" });
    const projectB = createProject(db, { remote: "github.com/acme/briefing-b", rootCommit: "root-b" });
    const other = readyBriefWithRun(db, projectB.id, "other-run");

    const seedScope = scope({ projectId: projectA.id, phase: "briefing" });
    const wrongCreate = expectStateError(() =>
      callTool(
        db,
        agent,
        "brief_create",
        { projectId: projectB.id, slug: "wrong-project", task: "Wrong", why: "Outside scope" },
        seedScope,
      ),
    );
    expect(wrongCreate.code).toBe("binding_mismatch");
    expect(wrongCreate.kind).toBe("needs_user");
    expect(listBriefs(db, projectB.id).some((brief) => brief.slug === "wrong-project")).toBe(false);

    const created = callTool(
      db,
      agent,
      "brief_create",
      { projectId: projectA.id, slug: "draft-a", task: "Draft A", why: "Why A" },
      seedScope,
    ) as { id: string };
    const boundScope = scope({ projectId: projectA.id, briefId: created.id, phase: "briefing" });

    expect((callTool(db, agent, "brief_get", { briefId: created.id }, boundScope) as { brief: { id: string } }).brief.id).toBe(
      created.id,
    );
    const otherGet = expectStateError(() =>
      callTool(db, agent, "brief_get", { briefId: other.brief.id }, boundScope),
    );
    expect(otherGet.code).toBe("binding_mismatch");

    const updated = callTool(
      db,
      agent,
      "brief_update",
      { briefId: created.id, patch: { task: "Updated A" } },
      boundScope,
    ) as { task: string };
    expect(updated.task).toBe("Updated A");
    const otherUpdate = expectStateError(() =>
      callTool(db, agent, "brief_update", { briefId: other.brief.id, patch: { task: "Wrong" } }, boundScope),
    );
    expect(otherUpdate.code).toBe("binding_mismatch");
    expect(getBrief(db, other.brief.id)?.task).toBe("Task other-run");

    const createdAgain = expectStateError(() =>
      callTool(
        db,
        agent,
        "brief_create",
        { projectId: projectA.id, slug: "second-draft", task: "Second", why: "Not bound" },
        boundScope,
      ),
    );
    expect(createdAgain.code).toBe("binding_mismatch");

    const submitted = callTool(db, agent, "brief_submit", { briefId: created.id }, boundScope) as {
      status: string;
    };
    expect(submitted.status).toBe("needs_user");
    expect(getBrief(db, created.id)?.submittedAt).toBeTruthy();
    expect(
      expectStateError(() => callTool(db, agent, "brief_submit", { briefId: other.brief.id }, boundScope)).code,
    ).toBe("binding_mismatch");

    const forbidden = [
      ["run_get", { runId: other.run.id }],
      ["run_list", { briefId: created.id }],
      [
        "journal_add",
        {
          briefId: created.id,
          runId: other.run.id,
          type: "decision",
          refs: [],
          decision: "Blocked",
          why: "Briefing scope",
          rejected: "None",
        },
      ],
      ["journal_search", { briefId: created.id }],
      ["verify_update", { itemId: other.verify.id, to: "đạt", evidence: "nope" }],
      ["wrap_request", { runId: other.run.id }],
    ] as const;
    for (const [name, args] of forbidden) {
      const error = expectStateError(() => callTool(db, agent, name, args, boundScope));
      expect(error.code).toBe("binding_mismatch");
      expect(error.kind).toBe("needs_user");
    }
    expect(getVerifyItem(db, other.verify.id)?.state).toBe("chưa-làm");
    expect(listJournalByRun(db, other.run.id).filter((entry) => entry.type === "decision")).toHaveLength(0);
    expect(getBrief(db, other.brief.id)?.status).toBe("ready");
  });

  it("run scope rejects wrong brief, wrong run and foreign verify items without mutation", () => {
    const db = openStore();
    const projectA = createProject(db, { remote: "github.com/acme/run-a", rootCommit: "root-a" });
    const projectB = createProject(db, { remote: "github.com/acme/run-b", rootCommit: "root-b" });
    const a = readyBriefWithRun(db, projectA.id, "run-a");
    const b = readyBriefWithRun(db, projectB.id, "run-b");
    const runScope = scope({
      projectId: projectA.id,
      briefId: a.brief.id,
      runId: a.run.id,
      phase: "run",
    });

    expect((callTool(db, agent, "brief_get", { briefId: a.brief.id }, runScope) as { brief: { id: string } }).brief.id).toBe(
      a.brief.id,
    );
    expect(expectStateError(() => callTool(db, agent, "brief_get", { briefId: b.brief.id }, runScope)).code).toBe(
      "binding_mismatch",
    );
    expect((callTool(db, agent, "run_get", { runId: a.run.id }, runScope) as { run: { id: string } }).run.id).toBe(
      a.run.id,
    );
    expect(expectStateError(() => callTool(db, agent, "run_get", { runId: b.run.id }, runScope)).code).toBe(
      "binding_mismatch",
    );
    expect((callTool(db, agent, "run_list", { briefId: a.brief.id }, runScope) as { id: string }[])[0]?.id).toBe(
      a.run.id,
    );
    expect(expectStateError(() => callTool(db, agent, "run_list", { briefId: b.brief.id }, runScope)).code).toBe(
      "binding_mismatch",
    );
    expect(expectStateError(() => callTool(db, agent, "brief_create", { projectId: projectA.id, slug: "nope", task: "No", why: "Run scope" }, runScope)).code).toBe(
      "binding_mismatch",
    );
    expect(expectStateError(() => callTool(db, agent, "brief_submit", { briefId: a.brief.id }, runScope)).code).toBe(
      "binding_mismatch",
    );

    expect(expectStateError(() => callTool(db, agent, "journal_search", { runId: b.run.id }, runScope)).code).toBe(
      "binding_mismatch",
    );
    expect(expectStateError(() => callTool(db, agent, "journal_search", { briefId: b.brief.id }, runScope)).code).toBe(
      "binding_mismatch",
    );
    expect(expectStateError(() => callTool(db, agent, "journal_search", {}, runScope)).code).toBe(
      "binding_mismatch",
    );
    expect(Array.isArray(callTool(db, agent, "journal_search", { runId: a.run.id }, runScope))).toBe(true);

    const wrongJournalArgs = {
      briefId: a.brief.id,
      runId: b.run.id,
      type: "decision",
      refs: [],
      decision: "Wrong run",
      why: "Outside scope",
      rejected: "None",
    };
    expect(expectStateError(() => callTool(db, agent, "journal_add", wrongJournalArgs, runScope)).code).toBe(
      "binding_mismatch",
    );
    expect(listJournalByRun(db, a.run.id).filter((entry) => entry.type === "decision")).toHaveLength(0);

    const wrongVerify = expectStateError(() =>
      callTool(db, agent, "verify_update", { itemId: b.verify.id, to: "đạt", evidence: "nope" }, runScope),
    );
    expect(wrongVerify.code).toBe("binding_mismatch");
    expect(getVerifyItem(db, b.verify.id)?.state).toBe("chưa-làm");
    const updatedVerify = callTool(
      db,
      agent,
      "verify_update",
      { itemId: a.verify.id, to: "đạt", evidence: "test green" },
      runScope,
    ) as { state: string };
    expect(updatedVerify.state).toBe("đạt");

    expect(expectStateError(() => callTool(db, agent, "wrap_request", { runId: b.run.id }, runScope)).code).toBe(
      "binding_mismatch",
    );
    expect(getBrief(db, b.brief.id)?.status).toBe("ready");

    const journal = callTool(
      db,
      agent,
      "journal_add",
      {
        briefId: a.brief.id,
        runId: a.run.id,
        type: "decision",
        refs: [],
        decision: "Use scoped binding",
        why: "Run scope matches",
        rejected: "Unbound",
      },
      runScope,
    ) as { decision: string };
    expect(journal.decision).toBe("Use scoped binding");
    const wrapped = callTool(db, agent, "wrap_request", { runId: a.run.id }, runScope) as {
      ok: boolean;
      run: { outcome: string };
    };
    expect(wrapped.ok).toBe(true);
    expect(wrapped.run.outcome).toBe("wrapped");
  });

  it("resolves HTTP tool calls from env scope headers or a live host session", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runemark-mcp-binding-"));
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
        remote: "github.com/acme/http-binding",
        rootCommit: "http-root",
      });
      const brief = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "http-bound",
        task: "Bound task",
        why: "Check binding",
      });
      await post(`/api/briefs/${brief.brief.id}/approve`, humanHeaders, {});
      const run = await post("/api/runs", humanHeaders, { briefId: brief.brief.id, cwd: dir });
      const otherBrief = await post("/api/briefs", humanHeaders, {
        projectId: project.project.id,
        slug: "http-other",
        task: "Other task",
        why: "Other brief",
      });
      await post(`/api/briefs/${otherBrief.brief.id}/approve`, humanHeaders, {});
      const otherRun = await post("/api/runs", humanHeaders, { briefId: otherBrief.brief.id, cwd: dir });
      const machine = await post("/api/machines", humanHeaders, { label: "binding-agent" });
      const agentHeaders = { authorization: `Bearer ${machine.token}`, "content-type": "application/json" };

      const bare = await post("/api/tools/run_get", agentHeaders, { runId: run.run.id });
      expect(bare.ok).toBe(false);
      expect(bare.code).toBe("binding_missing");
      expect(bare.kind).toBe("needs_user");
      expect(bare.message).toContain("runemark open");

      const staticHeaders = {
        ...agentHeaders,
        [BINDING_HEADERS.projectId]: project.project.id,
        [BINDING_HEADERS.briefId]: brief.brief.id,
        [BINDING_HEADERS.runId]: run.run.id,
        [BINDING_HEADERS.phase]: "run",
      };
      const staticOk = await post("/api/tools/run_get", staticHeaders, { runId: run.run.id });
      expect(staticOk.ok).toBe(true);
      expect(staticOk.result.run.id).toBe(run.run.id);
      const staticMismatch = await post("/api/tools/run_get", staticHeaders, { runId: otherRun.run.id });
      expect(staticMismatch.ok).toBe(false);
      expect(staticMismatch.code).toBe("binding_mismatch");
      expect(staticMismatch.kind).toBe("needs_user");

      createAgentSession(started.db, {
        sessionKey: "binding-session-key",
        sessionId: "ses_host_1",
        hostRef: "opencode",
        projectId: project.project.id,
        briefId: brief.brief.id,
      });
      const hostHeaders = { ...agentHeaders, [BINDING_HEADERS.hostSession]: "ses_host_1" };
      const hostOk = await post("/api/tools/run_get", hostHeaders, { runId: run.run.id });
      expect(hostOk.ok).toBe(true);
      expect(hostOk.result.run.id).toBe(run.run.id);
      const hostMismatch = await post("/api/tools/run_get", hostHeaders, { runId: otherRun.run.id });
      expect(hostMismatch.ok).toBe(false);
      expect(hostMismatch.code).toBe("binding_mismatch");

      const unknownHost = await post(
        "/api/tools/run_get",
        { ...agentHeaders, [BINDING_HEADERS.hostSession]: "ses_unknown" },
        { runId: run.run.id },
      );
      expect(unknownHost.ok).toBe(false);
      expect(unknownHost.code).toBe("binding_missing");

      updateAgentSession(started.db, "binding-session-key", { lastSeenAt: "1970-01-01T00:00:00.000Z" });
      const expiredHost = await post("/api/tools/run_get", hostHeaders, { runId: run.run.id });
      expect(expiredHost.ok).toBe(false);
      expect(expiredHost.code).toBe("binding_missing");
      expect(expiredHost.message).toContain("expired");
    } finally {
      started.server.stop(true);
      started.db.close();
      if (previous === undefined) delete process.env.RUNEMARK_DB;
      else process.env.RUNEMARK_DB = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("MCP server rejects missing scope locally and forwards env scope or OpenCode _meta", async () => {
    const captured: { headers: Record<string, string>; body: unknown }[] = [];
    const mock = Bun.serve({
      port: 0,
      async fetch(request) {
        const body = await request.json();
        captured.push({ headers: Object.fromEntries(request.headers.entries()), body });
        return Response.json({ ok: true, result: { echo: body } });
      },
    });
    const serverPath = resolve(import.meta.dir, "../../src/mcp/server.ts");

    function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) {
        if (typeof value === "string" && !key.startsWith("RUNEMARK_")) env[key] = value;
      }
      return { ...env, RUNEMARK_URL: mock.url.origin, RUNEMARK_TOKEN: "test-agent-token", ...extra };
    }

    function startMcp(env: Record<string, string>) {
      const child = spawn(process.execPath, [serverPath], { env, stdio: ["pipe", "pipe", "pipe"] });
      let stderr = "";
      child.stderr.on("data", (chunk) => {
        stderr += String(chunk);
      });
      const reader = createInterface({ input: child.stdout });
      const queued: string[] = [];
      const waiters: ((line: string) => void)[] = [];
      reader.on("line", (line) => {
        const waiter = waiters.shift();
        if (waiter) waiter(line);
        else queued.push(line);
      });
      const nextLine = () =>
        new Promise<string>((resolveLine, rejectLine) => {
          if (queued.length) {
            resolveLine(queued.shift()!);
            return;
          }
          const timer = setTimeout(() => {
            const index = waiters.indexOf(onLine);
            if (index >= 0) waiters.splice(index, 1);
            rejectLine(new Error(`timeout waiting for MCP response: ${stderr}`));
          }, 5000);
          const onLine = (line: string) => {
            clearTimeout(timer);
            resolveLine(line);
          };
          waiters.push(onLine);
        });
      return {
        async request(payload: Record<string, unknown>): Promise<any> {
          child.stdin.write(`${JSON.stringify(payload)}\n`);
          const response = JSON.parse(await nextLine());
          return response.result;
        },
        async close() {
          child.stdin.end();
          child.kill();
          await new Promise<void>((resolveClose) => child.once("exit", () => resolveClose()));
        },
      };
    }

    try {
      const noScope = startMcp(cleanEnv());
      try {
        await noScope.request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
        const denied = await noScope.request({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "brief_get", arguments: { briefId: "brief-1" } },
        });
        expect(denied.isError).toBe(true);
        const deniedBody = JSON.parse(denied.content[0].text);
        expect(deniedBody).toMatchObject({ ok: false, code: "binding_missing", kind: "needs_user" });
        expect(deniedBody.message).toContain("runemark open");
        expect(captured).toHaveLength(0);
      } finally {
        await noScope.close();
      }

      const metaProcess = startMcp(cleanEnv());
      try {
        await metaProcess.request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
        const allowed = await metaProcess.request({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "brief_get",
            arguments: { briefId: "brief-1" },
            _meta: { [OPENCODE_SESSION_META_KEY]: "ses_meta_1" },
          },
        });
        expect(allowed.isError).toBe(false);
        const body = JSON.parse(allowed.content[0].text);
        expect(body.echo).toEqual({ briefId: "brief-1" });
        expect(captured).toHaveLength(1);
        expect(captured[0].headers[BINDING_HEADERS.hostSession]).toBe("ses_meta_1");
        expect(captured[0].headers[BINDING_HEADERS.projectId]).toBeUndefined();
      } finally {
        await metaProcess.close();
      }

      captured.length = 0;
      const envProcess = startMcp(
        cleanEnv({
          RUNEMARK_PROJECT_ID: "project-env",
          RUNEMARK_BRIEF_ID: "brief-env",
          RUNEMARK_RUN_ID: "run-env",
          RUNEMARK_PHASE: "run",
        }),
      );
      try {
        await envProcess.request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
        const allowed = await envProcess.request({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "brief_get",
            arguments: { briefId: "brief-env" },
            _meta: { [OPENCODE_SESSION_META_KEY]: "ses_ignored_when_env_set" },
          },
        });
        expect(allowed.isError).toBe(false);
        expect(captured).toHaveLength(1);
        expect(captured[0].headers[BINDING_HEADERS.projectId]).toBe("project-env");
        expect(captured[0].headers[BINDING_HEADERS.briefId]).toBe("brief-env");
        expect(captured[0].headers[BINDING_HEADERS.runId]).toBe("run-env");
        expect(captured[0].headers[BINDING_HEADERS.phase]).toBe("run");
        expect(captured[0].headers[BINDING_HEADERS.hostSession]).toBeUndefined();
      } finally {
        await envProcess.close();
      }
    } finally {
      mock.stop(true);
    }
  });
});
