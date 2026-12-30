# Wrap errors

`wrap_request` returns `{ ok: false, issues: [...] }`. Each issue has `code`, `kind`, `message`, and sometimes `item_id`.

| Kind | What to do |
|---|---|
| `self_fixable` | Run the missing evidence, update the item, retry. |
| `needs_user` | Give the human the issue list and stop. Do not invent evidence, reason, or approval. |

Common codes:

- `verify_unfinished`: item still `chưa-làm`.
- `verify_waiting_human`: item still `chờ-human`; the human chooses a verdict in the panel.
- `verify_reason_missing`: `chưa-đạt` or `chưa-kiểm` without a reason.
- `verify_human_unconfirmed`: human item closed without the human; the human chooses a verdict in the panel.
- `verify_evidence_missing`: `đạt` without evidence.
- `verify_locked`: only agent-group items are locked after a `needs_user` rejection; ask the human to unlock it for the agent to retry. Human-group items never get `verify_locked`.
- `journal_empty`: no agent journal entry; ask the human to declare the run empty or add an entry.

Comment errors:

- `comment_body_required`: comment body is empty.
- `comment_target_invalid`: target must be exactly one of a valid field or a verify item of the brief; replies attach to top-level comments only.
- `comment_not_found`: comment id not found.
- `comment_status_invalid`: `brief_comment_list` status must be `unread`, `read`, or `all`.
- `comment_resolved`: reply to a resolved comment; do not reply, tell the human.
- `brief_dropped`, `brief_done`: the brief is closed and cannot be commented.

After three rejected wraps, the run is stuck. The human resolves it.
