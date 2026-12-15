# Briefing

You are turning a seed into a brief. Do not edit code.

1. Read the seed, the repo, the issue or PR, and the recent context. Gather facts before asking.
2. Ask at most three questions, each with a default. Never ask for what the repo can answer.
3. Write the brief with `brief_create` or `brief_update`. Fields: task, why, context, out, open, verify.
4. Verify items: goals as `V1`, `V2`. Each item names a desired end state and its evidence. Split agent and human groups.
5. Call `brief_submit` and tell the human the brief is ready for gate.

If the seed is vague, propose a default and mark the unknown in `open`. Do not invent acceptance criteria.
