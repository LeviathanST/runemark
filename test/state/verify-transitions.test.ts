import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import { startRun, transitionVerify } from "../../src/state/machine.ts";
import { listVerifyByBrief } from "../../src/store/queries.ts";

describe("verify transitions", () => {
  it("AC-8 rejects chưa-đạt without a reason in both groups", () => {
    const { db, brief } = setup([
      { code: "V1", group: "agent", text: "agent check" },
      { code: "V2", group: "human", text: "human check" },
    ]);
    startRun(db, brief.id, human);
    const [agentItem, humanItem] = listVerifyByBrief(db, brief.id);

    expect(() => transitionVerify(db, agentItem.id, "chưa-đạt", {}, agent)).toThrow("requires a reason");
    expect(() => transitionVerify(db, humanItem.id, "chưa-đạt", {}, agent)).toThrow("requires a reason");
    expect(() => transitionVerify(db, agentItem.id, "chưa-đạt", { reason: "flaky" }, agent)).toThrow(
      "failing output",
    );

    const failed = transitionVerify(
      db,
      agentItem.id,
      "chưa-đạt",
      { evidence: "test failed", reason: "flaky" },
      agent,
    );
    expect(failed.state).toBe("chưa-đạt");
    expect(failed.reason).toBe("flaky");
  });
});
