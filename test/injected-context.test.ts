import { describe, expect, it } from "bun:test";
import {
  buildInjectedContext,
  defaultSkillDir,
  estimateTokens,
  extractHardRules,
  serializeInjectedContext,
} from "../src/injected-context.ts";

describe("injected context", () => {
  it("extracts only the Hard rules section from SKILL.md", () => {
    const rules = extractHardRules(
      ["# skill", "", "## Hard rules", "", "- rule one", "- rule two", "", "## Phase", "", "not a rule"].join("\n"),
    );
    expect(rules).toBe("- rule one\n- rule two");
    expect(() => extractHardRules("## Phase\n\nnothing")).toThrow("missing ## Hard rules");
  });

  it("injects hard rules, phase protocol and pointer for active phases", () => {
    const pointer = "Runemark context block.\nPhase: executing. Brief demo.";
    const executing = buildInjectedContext({ phase: "executing", pointer });
    expect(executing.parts.map((part) => part.kind)).toEqual(["hard_rules", "protocol", "pointer"]);
    expect(executing.text).toContain("Runemark hard rules:");
    expect(executing.text).toContain("Never approve a brief");
    expect(executing.text).not.toContain("## Phase");
    expect(executing.text).toContain("Runemark protocol (protocols/executing.md):");
    expect(executing.text).toContain("You are inside an approved run.");
    expect(executing.text).toContain(pointer);

    const briefing = buildInjectedContext({ phase: "briefing", pointer: "Phase: briefing." });
    expect(briefing.text).toContain("Runemark protocol (protocols/briefing.md):");
    expect(briefing.text).toContain("You are turning a seed into a brief.");

    const wrapping = buildInjectedContext({ phase: "wrapping", pointer: "Phase: wrapping." });
    expect(wrapping.text).toContain("Runemark protocol (protocols/wrapping.md):");
    expect(wrapping.text).toContain("Make every verify item final.");

    const waiting = buildInjectedContext({ phase: "waiting-human", pointer: "Phase: waiting-human." });
    expect(waiting.text).toContain("Runemark protocol (protocols/executing.md):");
  });

  it("adds resuming protocol when requested and omits rules for done", () => {
    const resuming = buildInjectedContext({
      phase: "executing",
      pointer: "Phase: executing.",
      includeResuming: true,
    });
    expect(resuming.text).toContain("Runemark protocol (protocols/resuming.md):");
    expect(resuming.text).toContain("# Resuming");

    const done = buildInjectedContext({ phase: "done", pointer: "Phase: done. Do not call runemark tools." });
    expect(done.parts).toHaveLength(1);
    expect(done.parts[0]?.kind).toBe("pointer");
    expect(done.text).toBe("Phase: done. Do not call runemark tools.");
    expect(done.text).not.toContain("Runemark hard rules:");
  });

  it("resolves the shipped skill directory and reports missing files clearly", () => {
    expect(defaultSkillDir()).toContain("skills/work");
    expect(() =>
      buildInjectedContext({ phase: "executing", pointer: "Phase: executing.", skillDir: "/nonexistent/runemark-skill" }),
    ).toThrow("cannot read SKILL.md");
  });

  it("serializes labeled parts with token estimates and protocol sources", () => {
    const injected = buildInjectedContext({ phase: "executing", pointer: "Phase: executing.\nRunemark context block." });
    const serialized = serializeInjectedContext(injected);
    expect(serialized.phase).toBe("executing");
    expect(serialized.parts.map((part) => part.label)).toEqual(["hard_rules", "protocol", "pointer"]);
    expect(serialized.parts[1]?.source).toBe("protocols/executing.md");
    expect(serialized.parts[0]?.chars).toBe(serialized.parts[0]?.text.length);
    expect(serialized.parts[0]?.tokens_est).toBe(estimateTokens(serialized.parts[0]!.text));
    expect(serialized.injected_tokens).toBe(
      serialized.parts.reduce((sum, part) => sum + part.tokens_est, 0),
    );
    expect(serialized.text).toBe(injected.text);
  });
});
