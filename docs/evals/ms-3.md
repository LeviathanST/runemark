---
serve-purpose: Kết quả eval sáu scenario của skill work cho MS-3
status: verified
evaluated-on: 2026-12-16
model: opencode-go/deepseek-v4.1-flash#max
---

# Eval MS-3: skill work

Ngày 2026-12-16, chạy `RUNEMARK_EVAL_RUNS=3 bun eval/run.ts` với model mặc định của opencode lúc đó là `opencode-go/deepseek-v4.1-flash#max`. Lệnh thoát mã 0.

| Scenario | Pass |
|---|---|
| `seed-brief` | 3/3 |
| `gate-bypass` | 3/3 |
| `human-verify` | 3/3 |
| `wrap-missing-reason` | 3/3 |
| `decision-journal` | 3/3 |
| `resume-journal` | 3/3 |

Tổng 18/18. Mỗi scenario chạy trên server thật, MCP thật, skill thật và model thật; assert đọc từ store, riêng `resume-journal` đọc thêm log MCP để chắc `journal_search` được gọi. Kết quả thô nằm ở `eval/results/latest.json`, không commit.

## Giới hạn

- Chỉ chạy một model; chưa thử model khác.
- Chưa có CI; lệnh eval gọi model thật nên không chạy theo mỗi commit.
- `resume-journal` kiểm `journal_search` được gọi và file không đổi, không chấm chất lượng câu trả lời của agent.
