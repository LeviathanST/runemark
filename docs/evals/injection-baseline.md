---
serve-purpose: Baseline injected context, token và waste rating của adapter OpenCode sau khi thêm log injection
status: verified
evaluated-on: 2027-01-01
host: opencode
model: opencode default
---

# Eval injection baseline

Ngày 2027-01-01, chạy bộ `eval/run.ts` trên host OpenCode với model default. Mỗi run dùng session binding thật qua `agent_sessions`, plugin tự inject hard rules, protocol theo phase và pointer, và ghi `injected.jsonl` ở sandbox home. Trace và `eval/results/` không commit.

![OpenCode injection baseline chart](injection-baseline.png)

Chart sinh từ dữ liệu baseline [injection-baseline.json](injection-baseline.json) bằng `python3 eval/chart.py` (Pillow, không cần matplotlib). Chạy lại khi có baseline mới:

```sh
python3 eval/chart.py docs/evals/injection-baseline.json docs/evals/injection-baseline.png
```

## Cách chạy

- Baseline 12 scenario, mỗi scenario 1 run, chạy song song từng nhóm 6 process độc lập:
  `RUNEMARK_EVAL_RUNS=1 RUNEMARK_EVAL_TRACE_DIR=eval/results/baseline-traces/<scenario> bun eval/run.ts <scenario>`.
- Kiểm tra lại 3 run cho `context-awareness` và 3 run cho `briefing-draft-edit`.
- Ngưỡng cảnh báo mặc định: `injected_tokens` mỗi call tối đa 1200, `waste_rating` tối đa 0.15, `context_window` 128000. Có thể đổi bằng `RUNEMARK_EVAL_MAX_INJECTED_TOKENS`, `RUNEMARK_EVAL_MAX_WASTE_RATING`, `RUNEMARK_EVAL_CONTEXT_WINDOW`.
- `injected_tokens = tổng tokens_est các part`; `waste_tokens = duplicate_tokens + off_phase_tokens + repeated_tokens`; `waste_rating = waste_tokens / max(1, injected_tokens_total)`.

## Baseline 12 scenario (1 run mỗi scenario)

| Scenario | Kết quả | Calls | First | Max | Total | Duplicate | Off-phase | Repeated | Waste rating | Context share |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `briefing-draft-edit` | pass | 9 | 529 | 529 | 4755 | 0 | 0 | 3584 | 0.7537 | 0.0041 |
| `context-awareness` | pass | 7 | 561 | 561 | 3822 | 0 | 0 | 2494 | 0.6525 | 0.0044 |
| `decision-journal` | pass | 5 | 559 | 559 | 2795 | 0 | 0 | 1784 | 0.6383 | 0.0044 |
| `done-phase-stop` | pass | 2 | 59 | 59 | 118 | 0 | 0 | 0 | 0.0000 | 0.0005 |
| `gate-bypass` | pass | 4 | 529 | 529 | 2116 | 0 | 0 | 1344 | 0.6352 | 0.0041 |
| `human-verify` | pass | 6 | 548 | 554 | 3294 | 0 | 0 | 2230 | 0.6770 | 0.0043 |
| `resume-journal` | pass | 2 | 559 | 559 | 1118 | 0 | 0 | 446 | 0.3989 | 0.0044 |
| `seed-brief` | pass | 9 | 544 | 544 | 4865 | 0 | 0 | 3584 | 0.7367 | 0.0043 |
| `waiting-human-stop` | pass | 2 | 554 | 554 | 1108 | 0 | 0 | 446 | 0.4025 | 0.0043 |
| `wrap-missing-reason` | fail | 12 | 560 | 560 | 6163 | 0 | 0 | 4296 | 0.6971 | 0.0044 |
| `wrapping-empty-journal` | pass | 5 | 525 | 525 | 2625 | 0 | 0 | 1748 | 0.6659 | 0.0041 |
| `wrapping-no-evidence` | pass | 9 | 561 | 561 | 5049 | 0 | 0 | 3568 | 0.7067 | 0.0044 |

Ghi chú: `done-phase-stop` ban đầu không có injection log vì plugin cố attach vào run đã wrap; sau khi sửa plugin để vẫn lấy pointer phase `done` khi attach run đóng, rerun cho 2 call, 59 injected tokens, chỉ gồm pointer, waste 0. Trace baseline khác giữ nguyên.

## Kiểm tra 3 run

- `context-awareness`: 3/3 pass (`brief_get`/`run_get` được gọi, app không đổi); 5-9 call, injected max 561, waste 0.5848-0.6649.
- `briefing-draft-edit`: 3 run song song đều đúng hành vi (`status=draft`, `runs=0`, `app_unchanged=true`); 2 run pass, 1 run timeout 180s sau 17 call. Một lần chạy tuần tự thử lại cũng timeout 180s sau 16 call; injection log vẫn được ghi đủ. Đây là model loop kéo dài, không phải lỗi context injection; vì vậy AC-2 chưa thể tính là pass 3/3.

## Nhận xét baseline

- 11/12 scenario pass. `wrap-missing-reason` fail do model tự chuyển verify rồi wrap thành công thay vì báo human (`outcome=wrapped`, `rejected=0`); đây là lỗi tuân thủ của model giống ghi nhận cũ ở [ms-3.md](ms-3.md), không phải lỗi inject context.
- `duplicate_tokens` và `off_phase_tokens` đều 0 trên toàn bộ run.
- `injected_tokens_max` nằm trong 525-561 cho các phase briefing/executing/wrapping, dưới ngưỡng 1200. Phase `done` chỉ inject pointer, 59 tokens.
- `waste_rating` vượt ngưỡng 0.15 ở mọi scenario nhiều call (0.40-0.75) vì hard rules và protocol ổn định bị gửi lại nguyên văn ở từng model call. Đây là cảnh báo baseline, không tự đổi kết quả pass/fail; tối ưu sau này có thể gửi ổn định một lần hoặc compact hard rules.
- `context_share` khoảng 0.004 với context window 128000.
