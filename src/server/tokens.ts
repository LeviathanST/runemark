import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Database } from "bun:sqlite";
import { databasePath } from "../runtime.ts";
import { createMachine, findMachineByToken } from "../store/queries.ts";

export function humanTokenPath(): string {
  if (process.env.RUNEMARK_HUMAN_TOKEN_FILE) return process.env.RUNEMARK_HUMAN_TOKEN_FILE;
  const dbPath = databasePath();
  return join(dirname(dbPath === ":memory:" ? join(process.cwd(), "runemark.db") : dbPath), "human.token");
}

export function agentTokenPath(): string {
  if (process.env.RUNEMARK_AGENT_TOKEN_FILE) return process.env.RUNEMARK_AGENT_TOKEN_FILE;
  return join(dirname(humanTokenPath()), "agent.token");
}

export function readHumanToken(path = humanTokenPath()): string | null {
  try {
    const token = readFileSync(path, "utf8").trim();
    return token || null;
  } catch {
    return null;
  }
}

export function ensureHumanToken(db: Database, path = humanTokenPath()): string {
  const existing = readHumanToken(path);
  if (existing && findMachineByToken(db, existing)?.role === "human") return existing;

  const { token } = createMachine(db, { label: "local-human", role: "human" });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, token + "\n", { mode: 0o600 });
  chmodSync(path, 0o600);
  return token;
}

export function readAgentToken(path = agentTokenPath()): string | null {
  try {
    const token = readFileSync(path, "utf8").trim();
    return token || null;
  } catch {
    return null;
  }
}

export function ensureAgentToken(db: Database, path = agentTokenPath()): string {
  const existing = readAgentToken(path);
  if (existing && findMachineByToken(db, existing)?.role === "agent") return existing;

  const { token } = createMachine(db, { label: "local-agent", role: "agent" });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, token + "\n", { mode: 0o600 });
  chmodSync(path, 0o600);
  return token;
}
