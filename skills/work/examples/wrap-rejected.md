# Wrap rejected

Server returns:

```json
{
  "ok": false,
  "issues": [
    { "code": "verify_reason_missing", "kind": "needs_user", "item_id": "v2", "message": "V2 is chưa-kiểm without a reason" }
  ]
}
```

Agent response: "The run cannot close. V2 is marked `chưa-kiểm` without a reason. What should I write, or do you want to check it now?"

Do not write a reason yourself. The human owns the reason.
