import { createApi } from "./api.ts";
import { PANEL_HTML } from "./panel.ts";
import { ensureHumanToken, humanTokenPath } from "./tokens.ts";
import { openRuntime } from "../runtime.ts";

export function startServer(options: { port?: number; hostname?: string; tokenPath?: string } = {}) {
  const db = openRuntime();
  const tokenPath = options.tokenPath ?? humanTokenPath();
  ensureHumanToken(db, tokenPath);
  const hostname = options.hostname ?? "127.0.0.1";
  const port = options.port ?? Number(process.env.RUNEMARK_PORT ?? 7878);
  const server = Bun.serve({
    hostname,
    port,
    fetch: createApi(db, PANEL_HTML),
  });
  const url = `http://${hostname === "0.0.0.0" ? "127.0.0.1" : hostname}:${server.port}`;
  return { server, db, url, tokenPath };
}
