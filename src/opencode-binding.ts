import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type OpencodeBinding = {
  url: string;
  tokenFile: string;
  cli: string;
  skillDir: string;
  sessionKey: string;
  hostRef: string;
  briefId: string | null;
  runId: string | null;
  projectId: string;
  eventLog: string;
};

export function bindingDir(): string {
  return process.env.RUNEMARK_BINDING_DIR ?? join(homedir(), ".local", "share", "runemark", "bindings");
}

export function bindingPath(sessionId: string, dir = bindingDir()): string {
  return join(dir, `${encodeURIComponent(sessionId)}.json`);
}

export function writeOpencodeBinding(
  sessionId: string,
  binding: OpencodeBinding,
  dir = bindingDir(),
): string {
  mkdirSync(dir, { recursive: true });
  const path = bindingPath(sessionId, dir);
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(binding), { mode: 0o600 });
  renameSync(tmp, path);
  return path;
}

export function removeOpencodeBinding(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch {
    // Best effort cleanup after the host exits.
  }
}
