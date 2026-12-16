import { describe, expect, it } from "bun:test";
import { openStore } from "../../src/store/db.ts";
import { createMachine, findMachineByToken, revokeMachine } from "../../src/store/queries.ts";

describe("machines", () => {
  it("AC-11 maps a token to its role and rejects a revoked token", () => {
    const db = openStore();
    const human = createMachine(db, { label: "local-human", role: "human" });
    const agent = createMachine(db, { label: "agent", role: "agent" });

    expect(findMachineByToken(db, human.token)?.role).toBe("human");
    expect(findMachineByToken(db, agent.token)?.role).toBe("agent");

    revokeMachine(db, agent.machine.id);
    expect(findMachineByToken(db, agent.token)).toBeNull();
    expect(findMachineByToken(db, human.token)?.role).toBe("human");
  });
});
