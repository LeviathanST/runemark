import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Database } from "bun:sqlite";
import { openStore } from "./store/db.ts";

export function databasePath(): string {
  if (process.env.RUNEMARK_DB) return process.env.RUNEMARK_DB;
  return join(homedir(), ".local", "share", "runemark", "runemark.db");
}

export function adapterEventsPath(): string {
  if (process.env.RUNEMARK_ADAPTER_LOG) return resolve(process.env.RUNEMARK_ADAPTER_LOG);
  const dbPath = databasePath();
  const dir = dbPath === ":memory:" ? join(homedir(), ".local", "share", "runemark") : dirname(dbPath);
  return join(dir, "adapter-events.jsonl");
}

export function openRuntime(): Database {
  const path = databasePath();
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  return openStore(path);
}
