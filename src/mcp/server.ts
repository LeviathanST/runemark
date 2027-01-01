import { createInterface } from "node:readline";
import { appendFileSync } from "node:fs";
import { tools } from "./tools.ts";
import {
  BINDING_HEADERS,
  BINDING_MISSING_MESSAGE,
  bindingHeadersForScope,
  extractHostSessionId,
  parseEnvBindingScope,
} from "./scope.ts";

type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: string | number;
  method: string;
  params?: Record<string, unknown>;
};

function send(payload: unknown): void {
  process.stdout.write(JSON.stringify(payload) + "\n");
}

function result(id: string | number | undefined, value: unknown): void {
  send({ jsonrpc: "2.0", id, result: value });
}

function rpcError(id: string | number | undefined, code: number, message: string): void {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

function toolResult(id: string | number | undefined, value: unknown, isError = false): void {
  result(id, {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
    isError,
  });
}

function bindingToolError(id: string | number | undefined, message: string): void {
  toolResult(
    id,
    {
      ok: false,
      code: "binding_missing",
      kind: "needs_user",
      message,
      issues: [{ code: "binding_missing", kind: "needs_user", message }],
    },
    true,
  );
}

async function callRemote(
  name: string,
  args: Record<string, unknown>,
  bindingHeaders: Record<string, string>,
): Promise<unknown> {
  const token = process.env.RUNEMARK_TOKEN;
  if (!token) throw new Error("RUNEMARK_TOKEN is not set for the runemark MCP server");
  const base = (process.env.RUNEMARK_URL ?? "http://127.0.0.1:7878").replace(/\/$/, "");
  const response = await fetch(`${base}/api/tools/${encodeURIComponent(name)}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      ...bindingHeaders,
    },
    body: JSON.stringify(args),
  });
  const payload = (await response.json()) as { ok?: boolean; result?: unknown; message?: string };
  if (!response.ok) throw new Error(payload.message ?? `HTTP ${response.status}`);
  if (payload.ok === false) {
    const error = new Error(payload.message ?? "tool failed") as Error & {
      code?: string;
      kind?: string;
      issues?: unknown;
    };
    error.code = (payload as { code?: string }).code;
    error.kind = (payload as { kind?: string }).kind;
    error.issues = (payload as { issues?: unknown }).issues;
    throw error;
  }
  return payload.result;
}

const rl = createInterface({ input: process.stdin });

rl.on("line", async (line) => {
  if (!line.trim()) return;
  let request: JsonRpcRequest;
  try {
    request = JSON.parse(line);
  } catch {
    rpcError(undefined, -32700, "parse error");
    return;
  }

  const id = request.id;
  if (request.method === "initialize") {
    result(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "runemark", version: "0.0.0" },
    });
    return;
  }
  if (request.method === "notifications/initialized") return;
  if (request.method === "ping") {
    result(id, {});
    return;
  }
  if (request.method === "tools/list") {
    result(id, { tools });
    return;
  }
  if (request.method === "tools/call") {
    const params = request.params ?? {};
    const name = String(params.name);
    const args = (params.arguments ?? {}) as Record<string, unknown>;
    if (process.env.RUNEMARK_MCP_LOG) {
      try {
        appendFileSync(process.env.RUNEMARK_MCP_LOG, JSON.stringify({ name, arguments: args }) + "\n");
      } catch {
        // Logging is an eval aid, never a reason to fail a tool call.
      }
    }
    const envScope = parseEnvBindingScope(process.env);
    let bindingHeaders: Record<string, string>;
    if (envScope.error) {
      bindingToolError(id, envScope.error);
      return;
    }
    if (envScope.scope) {
      bindingHeaders = bindingHeadersForScope(envScope.scope);
    } else {
      const hostSessionId = extractHostSessionId(params);
      if (!hostSessionId) {
        bindingToolError(id, BINDING_MISSING_MESSAGE);
        return;
      }
      bindingHeaders = { [BINDING_HEADERS.hostSession]: hostSessionId };
    }
    try {
      toolResult(id, await callRemote(name, args, bindingHeaders));
    } catch (error) {
      toolResult(
        id,
        {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
          code: (error as { code?: string }).code,
          kind: (error as { kind?: string }).kind,
          issues: (error as { issues?: unknown }).issues,
        },
        true,
      );
    }
    return;
  }
  rpcError(id, -32601, `method not found: ${request.method}`);
});
