import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Database } from "bun:sqlite";
import { openStore } from "./store/db.ts";

export function databasePath(): string {
  if (process.env.RUNEMARK_DB) return process.env.RUNEMARK_DB;
  return join(homedir(), ".local", "share", "runemark", "runemark.db");
}

export function openRuntime(): Database {
  const path = databasePath();
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  return openStore(path);
}
