import { openStore } from "../src/store/db.ts";
import { createBrief, createProject, createVerifyItem } from "../src/store/queries.ts";
import { approveBrief } from "../src/state/machine.ts";
import type { ActorKind, VerifyGroup } from "../src/types.ts";

export const human = { kind: "human" as ActorKind, id: "human-test" };
export const agent = { kind: "agent" as ActorKind, id: "agent-test" };

export function setup(
  verify: { code: string; group: VerifyGroup; text: string }[] = [],
): {
  db: ReturnType<typeof openStore>;
  project: ReturnType<typeof createProject>;
  brief: ReturnType<typeof createBrief>;
} {
  const db = openStore();
  const project = createProject(db, { remote: "github.com/acme/app", rootCommit: "root-1" });
  const draft = createBrief(db, {
    projectId: project.id,
    slug: "demo",
    task: "Do the thing",
    why: "Because the thing is needed",
  });
  for (const item of verify) {
    createVerifyItem(db, { briefId: draft.id, ...item });
  }
  const brief = approveBrief(db, draft.id, human);
  return { db, project, brief };
}
