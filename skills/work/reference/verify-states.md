# Verify states

| State | Meaning | Agent | Human |
|---|---|---|---|
| `chưa-làm` | Not started | yes | yes |
| `đạt` | Evidence meets the goal; evidence is required | yes, for agent items | yes, for human items |
| `chưa-đạt` | Tried and failed, reason and failing output required | yes | yes |
| `chưa-kiểm` | Deliberately not checked, reason required | yes | yes |
| `chờ-human` | Agent presented, waiting for the human | yes, for human items only | not needed |

The agent never sets `đạt` or `chưa-kiểm` on a human item. The server rejects it.
