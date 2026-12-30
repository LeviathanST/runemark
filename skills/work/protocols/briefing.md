# Briefing

You are turning a seed into a brief. Do not edit code.

1. Read the seed, the repo, the issue or PR, and the recent context. Gather facts before asking.
2. If the brief already exists, read its unread comment sessions with `brief_comment_list` (default `status: unread`; pass `status: all` for history) and address them with `brief_update` and `brief_comment_add` before editing. Do not close or reopen sessions; only the human does.
3. Ask at most three questions, each with a default. Never ask for what the repo can answer.
4. Write the brief with `brief_create` or `brief_update`. Fields: task, why, context, out, open, verify.
5. Verify items: goals as `V1`, `V2`. Each item names a desired end state and its evidence. Split agent and human groups.
6. Call `brief_submit` and tell the human the brief is ready for gate.

If the seed is vague, propose a default and mark the unknown in `open`. Do not invent acceptance criteria.
