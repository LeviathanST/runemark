import { describe, expect, it } from "bun:test";
import {
  buildOpenPickerChoices,
  firstEnabledChoice,
  moveOpenPickerSelection,
  type OpenPickerBrief,
} from "../src/open-picker-model.ts";

function brief(overrides: Partial<OpenPickerBrief> & { id: string; slug: string }): OpenPickerBrief {
  return {
    status: "draft",
    reviewState: "new",
    activeRun: null,
    claim: null,
    resume: null,
    ...overrides,
  };
}

describe("open picker model", () => {
  it("builds status, resume, active run and busy rows", () => {
    const choices = buildOpenPickerChoices([
      brief({ id: "b1", slug: "draft-changed", reviewState: "changed" }),
      brief({
        id: "b2",
        slug: "active-run",
        status: "ready",
        reviewState: null,
        activeRun: { id: "run-2", attempt: 2 },
        resume: { sessionId: "ses_abcdefgh1234", hostRef: "opencode" },
      }),
      brief({
        id: "b3",
        slug: "busy",
        claim: { live: true, sessionId: "ses_live", hostRef: "opencode", lastSeenAt: "2026-12-31T00:00:00.000Z" },
      }),
    ]);

    expect(choices.map((choice) => choice.label)).toEqual([
      "draft-changed",
      "active-run",
      "busy",
      "[+] New brief",
    ]);
    expect(choices[0].badge).toBe("draft · changed");
    expect(choices[0].tone).toBe("warn");
    expect(choices[0].plainLabel).toBe("draft-changed [draft (changed)]");

    expect(choices[1].badge).toBe("ready");
    expect(choices[1].tone).toBe("accent");
    expect(choices[1].meta).toBe("active run #2 · resume opencode ses_abcd");
    expect(choices[1].plainLabel).toBe(
      "active-run [ready, active run #2, resume opencode ses_abcd]",
    );

    expect(choices[2].disabled).toBe(true);
    expect(choices[2].meta).toBe("busy ses_live (opencode)");
    expect(choices[2].reason).toContain("busy");
    expect(choices[3].kind).toBe("new");
    expect(choices[3].plainLabel).toBe("[+] New brief");
  });

  it("enables busy briefs with takeover and navigates only enabled rows", () => {
    const busy = brief({
      id: "b1",
      slug: "busy",
      claim: { live: true, sessionId: "ses_live", hostRef: "opencode", lastSeenAt: "2026-12-31T00:00:00.000Z" },
    });
    const free = brief({ id: "b2", slug: "free" });
    const normal = buildOpenPickerChoices([busy, free]);
    expect(normal[0].disabled).toBe(true);
    expect(firstEnabledChoice(normal)).toBe(1);
    expect(moveOpenPickerSelection(normal, 1, 1)).toBe(2);
    expect(moveOpenPickerSelection(normal, 2, 1)).toBe(1);
    expect(moveOpenPickerSelection(normal, 1, -1)).toBe(2);

    const takeover = buildOpenPickerChoices([busy, free], { takeover: true });
    expect(takeover[0].disabled).toBe(false);
    expect(takeover[0].reason).toBeUndefined();
    expect(firstEnabledChoice(takeover)).toBe(0);
    expect(moveOpenPickerSelection(takeover, 2, 1)).toBe(0);
  });

  it("returns only the new brief row when the project has no briefs", () => {
    const choices = buildOpenPickerChoices([]);
    expect(choices).toHaveLength(1);
    expect(choices[0].kind).toBe("new");
    expect(firstEnabledChoice(choices)).toBe(0);
  });
});
