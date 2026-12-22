import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import { startRun, transitionVerify } from "../../src/state/machine.ts";
import { latestVerifyActor, listVerifyByBrief } from "../../src/store/queries.ts";

describe("verify authorization", () => {
  it("AC-6 refuses a human item closed by the agent", () => {
    const { db, brief } = setup([{ code: "V1", group: "human", text: "human accepts" }]);
    startRun(db, brief.id, human);
    const item = listVerifyByBrief(db, brief.id)[0];

    let error: unknown;
    try {
      transitionVerify(db, item.id, "đạt", { evidence: "agent says ok" }, agent);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("human");
    expect((error as Error).message).toContain("deliberate human-only barrier");
  });

  it("AC-7 lets the agent present and the human close a human item", () => {
    const { db, brief } = setup([{ code: "V1", group: "human", text: "human accepts" }]);
    startRun(db, brief.id, human);
    const item = listVerifyByBrief(db, brief.id)[0];

    const presented = transitionVerify(db, item.id, "chờ-human", { evidence: "agent evidence" }, agent);
    expect(presented.state).toBe("chờ-human");

    const closed = transitionVerify(db, item.id, "đạt", { evidence: "human confirms", reason: "human checked" }, human);
    expect(closed.state).toBe("đạt");
    expect(latestVerifyActor(db, item.id)).toBe("human");
  });
});
