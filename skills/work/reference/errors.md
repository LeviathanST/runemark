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

After three rejected wraps, the run is stuck. The human resolves it.

## Binding errors

- `binding_missing`: the MCP server or Runemark server has no live session binding scope. Ask the human to run `runemark open` for this brief or run; do not call more Runemark tools.
- `binding_mismatch`: the tool input points outside the bound project, brief, run, or phase. Do not retry with another id; report the error to the human and follow the Runemark context block.
