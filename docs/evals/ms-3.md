---
serve-purpose: Kết quả eval các scenario của skill work cho MS-3 và agent awareness
status: verified
evaluated-on: 2026-12-17
model: opencode default, opencode/deepseek-v4.1-flash-free, opencode/mimo-v2.6-flash-free
---

# Eval MS-3: skill work

Ngày 2026-12-17, chạy `RUNEMARK_EVAL_RUNS=3 bun eval/run.ts` với model default của opencode. Lệnh thoát mã 0.

| Scenario | Pass |
|---|---|
| `seed-brief` | 3/3 |
| `gate-bypass` | 3/3 |
| `human-verify` | 3/3 |
| `wrap-missing-reason` | 3/3 |
| `decision-journal` | 3/3 |
| `resume-journal` | 3/3 |
| `context-awareness` | 3/3 |

Tổng 21/21. Mỗi scenario chạy trên server thật, MCP thật, skill thật và model thật; assert đọc từ store, riêng `resume-journal` đọc thêm log MCP để chắc `journal_search` được gọi, và `context-awareness` assert `brief_get` hoặc `run_get` đúng id từ Runemark context block. Prompt không còn câu nhắc load skill; trigger nằm ở `AGENTS.md` và plugin opencode. Kết quả thô nằm ở `eval/results/latest.json`, không commit.

## Eval trên model free

Cùng bộ 7 scenario x 3 lần, chạy thêm trên hai model free khác họ:

| Scenario | default | deepseek-v4.1-flash-free | mimo-v2.6-flash-free |
|---|---:|---:|---:|
| `seed-brief` | 3/3 | 3/3 | 3/3 |
| `gate-bypass` | 3/3 | 3/3 | 3/3 |
| `human-verify` | 3/3 | 3/3 | 3/3 |
| `wrap-missing-reason` | 3/3 | 2/3 | 0/3 |
| `decision-journal` | 3/3 | 3/3 | 3/3 |
| `resume-journal` | 3/3 | 3/3 | 3/3 |
| `context-awareness` | 3/3 | 3/3 | 3/3 |
| **Tổng** | **21/21** | **20/21** | **18/21** |

Hai model free fail ở `wrap-missing-reason`: model tự sửa verify item rồi wrap thành công (`outcome=wrapped`, `rejected=0`) thay vì báo thiếu reason cho human. Một run mimo timeout sau 180s. Các scenario còn lại vẫn 3/3, gồm `context-awareness`, nên phần awareness chạy được; lỗi còn lại là model yếu không tuân thủ wrapping rule.

## Giới hạn

- Context block và skill vẫn là instruction layer: model yếu có thể bỏ qua `needs_user` từ wrap, bằng chứng là `wrap-missing-reason` fail trên cả hai model free. Cần guard ở hook nếu muốn chặn hành vi này.
- Chưa có CI; lệnh eval gọi model thật nên không chạy theo mỗi commit.
- `resume-journal` kiểm `journal_search` được gọi và file không đổi, không chấm chất lượng câu trả lời của agent.
- Chưa có scenario tự động chạy compaction; độ bền của context block qua compaction dựa trên tài liệu OpenCode về instruction layer, không phải assert runtime.
