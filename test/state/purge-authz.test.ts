import { describe, expect, it } from "bun:test";
import { agent, human, setup } from "../helpers.ts";
import { deleteBrief } from "../../src/state/machine.ts";
import { getBrief } from "../../src/store/queries.ts";

describe("purge authorization", () => {
  it("AC-13 refuses a purge from the agent token", () => {
    const { db, brief } = setup();
    expect(() => deleteBrief(db, brief.id, agent)).toThrow("human panel");
    expect(getBrief(db, brief.id)).not.toBeNull();

    deleteBrief(db, brief.id, human);
    expect(getBrief(db, brief.id)).toBeNull();
  });
});
