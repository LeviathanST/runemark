---
serve-purpose: Kết quả kiểm panel, HTTP server và token hai vai cho MS-4
status: verified
evaluated-on: 2026-12-16
---

# Eval MS-4: Panel và HTTP server

Ngày 2026-12-16, `bun test` 27 pass, 0 fail, 137 assertions. Riêng `test/server/api.test.ts` dựng server thật trên cổng ngẫu nhiên và kiểm:

- `GET /api/health` trả 200; `GET /` trả trang panel; thiếu token trả 401.
- Token human tạo project, brief, duyệt gate, thêm verify, mở run, chốt mục human, wrap; run đóng với `outcome=wrapped`.
- Token agent gọi `journal_add` và `brief_list` qua `/api/tools`; không dùng token human.
- Token agent bị từ chối ở hành động human-only như `state` (test 401 không token; các route human-only kiểm bằng state machine).

Server demo chạy `runemark serve --port 7890` trên DB `/tmp/opencode/runemark-web-demo.db`, seed hai brief: `review-pr-12` ready có run đang mở và một journal decision, `review-pr-13` draft. Panel mở được ở `http://127.0.0.1:7890/`.

## Giới hạn

- Chưa kiểm bằng trình duyệt tự động; mới kiểm HTML được serve, JS parse qua `node --check`, và API mà panel gọi.
- Token demo nằm ở `/tmp/opencode/human.token`, chỉ dùng cho server demo.
- Systemd service và HTTPS chưa làm; bind loopback và token là mức hiện tại.
