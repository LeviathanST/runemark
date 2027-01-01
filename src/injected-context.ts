import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PointerPhase } from "./pointer.ts";

export type InjectedPartKind = "hard_rules" | "protocol" | "pointer";

export type InjectedPart = {
  kind: InjectedPartKind;
  source?: string;
  text: string;
};

export type InjectedContext = {
  phase: PointerPhase;
  parts: InjectedPart[];
  text: string;
};

export type SerializedInjectedPart = {
  label: InjectedPartKind;
  source?: string;
  text: string;
  chars: number;
  tokens_est: number;
};

export type SerializedInjectedContext = {
  phase: PointerPhase;
  parts: SerializedInjectedPart[];
  text: string;
  injected_tokens: number;
};

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function serializeInjectedContext(injected: InjectedContext): SerializedInjectedContext {
  const parts = injected.parts.map((part) => {
    const chars = part.text.length;
    return {
      label: part.kind,
      ...(part.source ? { source: part.source } : {}),
      text: part.text,
      chars,
      tokens_est: estimateTokens(part.text),
    };
  });
  return {
    phase: injected.phase,
    parts,
    text: injected.text,
    injected_tokens: parts.reduce((sum, part) => sum + part.tokens_est, 0),
  };
}

export function defaultSkillDir(): string {
  if (process.env.RUNEMARK_SKILL_DIR) return resolve(process.env.RUNEMARK_SKILL_DIR);
  return resolve(import.meta.dir, "..", "skills", "work");
}

function readSkillText(skillDir: string, relativePath: string): string {
  const path = resolve(skillDir, relativePath);
  try {
    return readFileSync(path, "utf8").trim();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`cannot read ${relativePath} from ${skillDir}: ${message}`);
  }
}

export function extractHardRules(skillMarkdown: string): string {
  const lines = skillMarkdown.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === "## Hard rules");
  if (start === -1) throw new Error("SKILL.md is missing ## Hard rules");
  const collected: string[] = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^##\s+/.test(lines[index])) break;
    collected.push(lines[index]);
  }
  const rules = collected.join("\n").trim();
  if (!rules) throw new Error("SKILL.md ## Hard rules is empty");
  return rules;
}

function protocolFilesForPhase(phase: PointerPhase, includeResuming: boolean): string[] {
  if (phase === "done") return [];
  if (phase === "briefing") return ["protocols/briefing.md"];
  const files = phase === "wrapping" ? ["protocols/wrapping.md"] : ["protocols/executing.md"];
  if (includeResuming) files.push("protocols/resuming.md");
  return files;
}

export function buildInjectedContext(options: {
  phase: PointerPhase;
  pointer: string;
  skillDir?: string;
  includeResuming?: boolean;
}): InjectedContext {
  const skillDir = options.skillDir ? resolve(options.skillDir) : defaultSkillDir();
  const pointer = options.pointer.trim();
  if (!pointer) throw new Error("pointer text is empty");

  const parts: InjectedPart[] = [];
  const blocks: string[] = [];
  if (options.phase !== "done") {
    const skillMarkdown = readSkillText(skillDir, "SKILL.md");
    const hardRules = extractHardRules(skillMarkdown);
    parts.push({ kind: "hard_rules", text: hardRules });
    blocks.push(`Runemark hard rules:\n${hardRules}`);
    for (const file of protocolFilesForPhase(options.phase, Boolean(options.includeResuming))) {
      const protocol = readSkillText(skillDir, file);
      parts.push({ kind: "protocol", source: file, text: protocol });
      blocks.push(`Runemark protocol (${file}):\n${protocol}`);
    }
  }

  parts.push({ kind: "pointer", text: pointer });
  blocks.push(pointer);
  return { phase: options.phase, parts, text: blocks.join("\n\n") };
}
