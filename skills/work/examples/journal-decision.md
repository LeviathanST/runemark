# Decision entry

## J-3: Keep the gate snapshot instead of re-reading the brief

- refs: `src/state/machine.ts:118`, `docs/specs/store-schema.md`
- decision: Snapshot the approved brief when the run opens.
- why: The brief is a living document. Without a snapshot, a wrap cannot tell what the human approved.
- rejected: Re-read the live brief at wrap. It is cheaper, but it hides edits made during the run.
- evidence: `test/state/snapshot.test.ts`
