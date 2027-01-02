import { describe, expect, it } from "bun:test";
import {
  aggregateInjectedMetrics,
  computeRunInjectedMetrics,
  estimateTokens,
  parseInjectionLog,
  thresholdWarnings,
  type InjectionLogEntry,
} from "../../eval/injected-metrics.ts";

function entry(overrides: Partial<InjectionLogEntry> & { call: number; phase: string; parts: InjectionLogEntry["parts"]; injected_tokens: number }): InjectionLogEntry {
  return {
    scenario: "fixture",
    run: 1,
    ...overrides,
  };
}

describe("injected metrics", () => {
  it("computes tokens, duplicate and repeated lines on known entries", () => {
    const parts = [
      { label: "hard_rules", text: "Rule A\nRule B", tokens_est: 4 },
      { label: "protocol", source: "protocols/executing.md", text: "Rule B\nProtocol X", tokens_est: 5 },
      { label: "pointer", text: "Pointer Z", tokens_est: 3 },
    ];
    const entries = [
      entry({ call: 1, phase: "executing", parts, injected_tokens: 12 }),
      entry({ call: 2, phase: "executing", parts, injected_tokens: 12 }),
    ];
    const metrics = computeRunInjectedMetrics(entries, { contextWindow: 100 });
    expect(estimateTokens("Rule A")).toBe(2);
    expect(metrics).toEqual({
      calls: 2,
      injected_tokens_first: 12,
      injected_tokens_max: 12,
      injected_tokens_total: 24,
      context_share: 0.12,
      input_tokens: null,
      duplicate_tokens: 4,
      off_phase_tokens: 0,
      repeated_tokens: 9,
      waste_tokens: 13,
      waste_rating: 13 / 24,
    });
  });

  it("counts off-phase protocols and done rules, and allows resumed protocol only when resumed", () => {
    const entries = [
      entry({
        call: 1,
        phase: "wrapping",
        injected_tokens: 11,
        parts: [
          { label: "hard_rules", text: "Rule A", tokens_est: 2 },
          { label: "protocol", source: "protocols/executing.md", text: "Old protocol", tokens_est: 3 },
          { label: "protocol", source: "protocols/resuming.md", text: "Resume", tokens_est: 2 },
          { label: "pointer", text: "Phase wrapping", tokens_est: 4 },
        ],
      }),
      entry({
        call: 2,
        phase: "done",
        injected_tokens: 10,
        parts: [
          { label: "hard_rules", text: "Rule A", tokens_est: 2 },
          { label: "protocol", source: "protocols/briefing.md", text: "x", tokens_est: 1 },
          { label: "pointer", text: "Do not call runemark tools.", tokens_est: 7 },
        ],
      }),
    ];
    const metrics = computeRunInjectedMetrics(entries);
    expect(metrics.duplicate_tokens).toBe(0);
    expect(metrics.off_phase_tokens).toBe(8);
    expect(metrics.repeated_tokens).toBe(2);
    expect(metrics.injected_tokens_total).toBe(21);
    expect(metrics.waste_tokens).toBe(10);
    expect(metrics.waste_rating).toBe(10 / 21);

    const resumed = computeRunInjectedMetrics([
      entry({
        call: 1,
        phase: "executing",
        resumed: true,
        injected_tokens: 2,
        parts: [{ label: "protocol", source: "protocols/resuming.md", text: "Resume", tokens_est: 2 }],
      }),
    ]);
    expect(resumed.off_phase_tokens).toBe(0);

    const doneRuleInWrapping = computeRunInjectedMetrics([
      entry({
        call: 1,
        phase: "wrapping",
        injected_tokens: 6,
        parts: [
          { label: "pointer", text: "Phase: wrapping.\nDo not call runemark tools.", tokens_est: 6 },
        ],
      }),
    ]);
    expect(doneRuleInWrapping.off_phase_tokens).toBe(6);
  });

  it("uses real input_tokens when available, warns above thresholds and aggregates runs", () => {
    const entries = [
      entry({
        call: 1,
        phase: "briefing",
        input_tokens: 300,
        injected_tokens: 12,
        parts: [{ label: "pointer", text: "Pointer Z", tokens_est: 12 }],
      }),
    ];
    const metrics = computeRunInjectedMetrics(entries, { contextWindow: 100 });
    expect(metrics.context_share).toBe(12 / 300);
    expect(metrics.input_tokens).toBe(300);
    expect(
      thresholdWarnings(metrics, { maxInjectedTokensPerCall: 10, maxWasteRating: 0.15 }),
    ).toEqual(["injected_tokens_max 12 > 10"]);
    expect(
      thresholdWarnings(metrics, { maxInjectedTokensPerCall: 12, maxWasteRating: 0.15 }),
    ).toEqual([]);

    const aggregated = aggregateInjectedMetrics([
      { ...metrics, waste_rating: 0.5, injected_tokens_max: 12 },
      { ...metrics, waste_rating: 0.25, injected_tokens_max: 8 },
    ]);
    expect(aggregated).toEqual({
      runs: 2,
      injected_tokens_max: 12,
      waste_rating_mean: 0.375,
      waste_rating_max: 0.5,
      context_share_max: 12 / 300,
    });
  });

  it("parses JSONL logs, skips malformed lines and returns zeroes for empty runs", () => {
    const line = JSON.stringify({
      scenario: "s",
      run: 2,
      call: 1,
      phase: "briefing",
      parts: [{ label: "pointer", text: "P", chars: 1, tokens_est: 1 }],
      injected_tokens: 1,
    });
    const parsed = parseInjectionLog(`${line}\nnot json\n\n`);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.run).toBe(2);
    expect(computeRunInjectedMetrics([])).toMatchObject({
      calls: 0,
      injected_tokens_total: 0,
      waste_rating: 0,
    });
  });
});
