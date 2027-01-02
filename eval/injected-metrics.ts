import { readFileSync } from "node:fs";

export type InjectedLogPart = {
  label: string;
  source?: string;
  text: string;
  chars?: number;
  tokens_est?: number;
};

export type InjectionLogEntry = {
  scenario: string;
  run: number;
  call: number;
  phase: string;
  parts: InjectedLogPart[];
  injected_tokens: number;
  input_tokens?: number;
  resumed?: boolean;
};

export type RunInjectedMetrics = {
  calls: number;
  injected_tokens_first: number;
  injected_tokens_max: number;
  injected_tokens_total: number;
  context_share: number;
  input_tokens: number | null;
  duplicate_tokens: number;
  off_phase_tokens: number;
  repeated_tokens: number;
  waste_tokens: number;
  waste_rating: number;
};

export type InjectedSummaryMetrics = {
  runs: number;
  injected_tokens_max: number;
  waste_rating_mean: number;
  waste_rating_max: number;
  context_share_max: number;
};

export type EvalThresholds = {
  maxInjectedTokensPerCall: number;
  maxWasteRating: number;
  contextWindow: number;
};

export const DEFAULT_CONTEXT_WINDOW = 128_000;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function partTokens(part: InjectedLogPart): number {
  if (typeof part.tokens_est === "number" && Number.isFinite(part.tokens_est)) return part.tokens_est;
  return estimateTokens(String(part.text ?? ""));
}

function entryTokens(entry: InjectionLogEntry): number {
  if (typeof entry.injected_tokens === "number" && Number.isFinite(entry.injected_tokens)) {
    return entry.injected_tokens;
  }
  return entry.parts.reduce((sum, part) => sum + partTokens(part), 0);
}

function normalizeLine(line: string): string {
  return line.trim().replace(/\s+/g, " ").toLowerCase();
}

function duplicateTokensForCall(entry: InjectionLogEntry): number {
  const seen = new Set<string>();
  let tokens = 0;
  for (const part of entry.parts) {
    for (const line of String(part.text ?? "").split(/\r?\n/)) {
      const normalized = normalizeLine(line);
      if (!normalized) continue;
      if (seen.has(normalized)) tokens += estimateTokens(normalized);
      else seen.add(normalized);
    }
  }
  return tokens;
}

const EXPECTED_PROTOCOL_BY_PHASE: Record<string, string[]> = {
  briefing: ["protocols/briefing.md"],
  executing: ["protocols/executing.md"],
  "waiting-human": ["protocols/executing.md"],
  wrapping: ["protocols/wrapping.md"],
  done: [],
};

function offPhaseTokensForCall(entry: InjectionLogEntry): number {
  let tokens = 0;
  const phase = entry.phase;
  for (const part of entry.parts) {
    if (phase === "done") {
      if (part.label !== "pointer") tokens += partTokens(part);
      continue;
    }
    if (part.label === "protocol" && part.source) {
      const expected = EXPECTED_PROTOCOL_BY_PHASE[phase] ?? [];
      const resumingAllowed = entry.resumed === true && part.source === "protocols/resuming.md";
      if (!expected.includes(part.source) && !resumingAllowed) {
        tokens += partTokens(part);
      }
      continue;
    }
    if (part.label === "pointer" && /do not call runemark tools/i.test(String(part.text ?? ""))) {
      tokens += partTokens(part);
    }
  }
  return tokens;
}

function repeatedTokensAcrossCalls(entries: InjectionLogEntry[]): number {
  let tokens = 0;
  const seen = new Set<string>();
  for (const entry of entries) {
    const newKeys: string[] = [];
    for (const part of entry.parts) {
      if (part.label !== "hard_rules" && part.label !== "protocol") continue;
      const key =
        part.label === "protocol"
          ? `protocol|${part.source ?? ""}|${String(part.text ?? "").trim()}`
          : `hard_rules|${String(part.text ?? "").trim()}`;
      if (seen.has(key)) tokens += partTokens(part);
      else newKeys.push(key);
    }
    for (const key of newKeys) seen.add(key);
  }
  return tokens;
}

export function computeRunInjectedMetrics(
  inputEntries: InjectionLogEntry[],
  options: { contextWindow?: number } = {},
): RunInjectedMetrics {
  const entries = [...inputEntries].sort((a, b) => a.call - b.call);
  if (!entries.length) {
    return {
      calls: 0,
      injected_tokens_first: 0,
      injected_tokens_max: 0,
      injected_tokens_total: 0,
      context_share: 0,
      input_tokens: null,
      duplicate_tokens: 0,
      off_phase_tokens: 0,
      repeated_tokens: 0,
      waste_tokens: 0,
      waste_rating: 0,
    };
  }
  const perCall = entries.map(entryTokens);
  const injectedFirst = perCall[0] ?? 0;
  const injectedMax = Math.max(...perCall);
  const injectedTotal = perCall.reduce((sum, value) => sum + value, 0);
  const usage = entries
    .map((entry) => entry.input_tokens)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const inputTokens = usage.length ? Math.max(...usage) : null;
  const contextWindow =
    options.contextWindow && Number.isFinite(options.contextWindow) && options.contextWindow > 0
      ? options.contextWindow
      : DEFAULT_CONTEXT_WINDOW;
  const contextShare = injectedMax / Math.max(1, inputTokens ?? contextWindow);
  const duplicate = entries.reduce((sum, entry) => sum + duplicateTokensForCall(entry), 0);
  const offPhase = entries.reduce((sum, entry) => sum + offPhaseTokensForCall(entry), 0);
  const repeated = repeatedTokensAcrossCalls(entries);
  const waste = duplicate + offPhase + repeated;
  const wasteRating = Math.max(0, Math.min(1, waste / Math.max(1, injectedTotal)));
  return {
    calls: entries.length,
    injected_tokens_first: injectedFirst,
    injected_tokens_max: injectedMax,
    injected_tokens_total: injectedTotal,
    context_share: contextShare,
    input_tokens: inputTokens,
    duplicate_tokens: duplicate,
    off_phase_tokens: offPhase,
    repeated_tokens: repeated,
    waste_tokens: waste,
    waste_rating: wasteRating,
  };
}

export function aggregateInjectedMetrics(metrics: RunInjectedMetrics[]): InjectedSummaryMetrics {
  if (!metrics.length) {
    return {
      runs: 0,
      injected_tokens_max: 0,
      waste_rating_mean: 0,
      waste_rating_max: 0,
      context_share_max: 0,
    };
  }
  const wasteRatings = metrics.map((item) => item.waste_rating);
  return {
    runs: metrics.length,
    injected_tokens_max: Math.max(...metrics.map((item) => item.injected_tokens_max)),
    waste_rating_mean: wasteRatings.reduce((sum, value) => sum + value, 0) / metrics.length,
    waste_rating_max: Math.max(...wasteRatings),
    context_share_max: Math.max(...metrics.map((item) => item.context_share)),
  };
}

export function thresholdWarnings(metrics: RunInjectedMetrics, thresholds: EvalThresholds): string[] {
  const warnings: string[] = [];
  if (metrics.injected_tokens_max > thresholds.maxInjectedTokensPerCall) {
    warnings.push(
      `injected_tokens_max ${metrics.injected_tokens_max} > ${thresholds.maxInjectedTokensPerCall}`,
    );
  }
  if (metrics.waste_rating > thresholds.maxWasteRating) {
    warnings.push(
      `waste_rating ${metrics.waste_rating.toFixed(4)} > ${thresholds.maxWasteRating}`,
    );
  }
  return warnings;
}

export function parseInjectionLog(text: string): InjectionLogEntry[] {
  const entries: InjectionLogEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as Partial<InjectionLogEntry>;
      if (
        !parsed ||
        typeof parsed.scenario !== "string" ||
        typeof parsed.phase !== "string" ||
        !Array.isArray(parsed.parts)
      ) {
        continue;
      }
      entries.push({
        scenario: parsed.scenario,
        run: Number(parsed.run ?? 0),
        call: Number(parsed.call ?? 0),
        phase: parsed.phase,
        parts: parsed.parts as InjectedLogPart[],
        injected_tokens: Number(parsed.injected_tokens ?? 0),
        ...(typeof parsed.input_tokens === "number" ? { input_tokens: parsed.input_tokens } : {}),
        ...(parsed.resumed === true ? { resumed: true } : {}),
      });
    } catch {
      // Ignore truncated or malformed lines.
    }
  }
  return entries;
}

export function readInjectionLog(path: string): InjectionLogEntry[] {
  try {
    return parseInjectionLog(readFileSync(path, "utf8"));
  } catch {
    return [];
  }
}

export function thresholdsFromEnv(): EvalThresholds {
  const positive = (value: string | undefined, fallback: number): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };
  return {
    maxInjectedTokensPerCall: positive(process.env.RUNEMARK_EVAL_MAX_INJECTED_TOKENS, 1200),
    maxWasteRating: positive(process.env.RUNEMARK_EVAL_MAX_WASTE_RATING, 0.15),
    contextWindow: positive(process.env.RUNEMARK_EVAL_CONTEXT_WINDOW, DEFAULT_CONTEXT_WINDOW),
  };
}
