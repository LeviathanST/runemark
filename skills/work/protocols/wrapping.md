# Wrapping

1. Make every verify item final. `đạt` needs evidence. `chưa-đạt` needs the failing output and a reason. `chưa-kiểm` needs a reason.
2. Ensure at least one agent journal entry exists, or ask the human to declare the run empty.
3. Call `wrap_request`.
4. If it returns issues:
   - `kind=self_fixable`: run the missing evidence and retry.
   - `kind=needs_user`: give the human the issue list and stop. Do not fill it yourself. The item is locked with the agent; wait for the human to unlock it before updating that item again.
5. On success, report the run outcome and the journal entry that matters most.
