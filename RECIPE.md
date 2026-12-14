# runemark

runemark lưu ý định công việc dưới dạng brief được human duyệt trước, ghi lại quyết định trong lúc làm, và cho human chấm cuối ở vòng wrap. Agent làm việc trong một run gắn với brief hiện tại; khi context trống hoặc session mới mở, agent đọc brief và journal từ store thay vì phải mô tả lại từ đầu.

Phạm vi: một người dùng, nhiều repo, một server local làm trung tâm. Ngoài phạm vi: xem [Non-goals](docs/architecture.md#b3-non-goals).

## Cho ai

Hiện tại là một người, chính tác giả, trên một máy. Kiến trúc hướng multi-machine ngay từ đầu: một máy chạy server và giữ DB trung tâm, các máy khác là client nối vào qua mạng riêng. Chi tiết ở [docs/architecture.md](docs/architecture.md), mục B1.

Khi chạy được, ngày làm việc đổi ở đúng một chỗ: bạn không phải gõ lại mô tả việc cho agent mới. Bạn duyệt brief một lần, agent sau đọc brief và journal là làm tiếp được.

## Ingredients

| Thành phần | Vai trò | Ghi chú |
|---|---|---|
| Store SQLite | Brief, run, journal, verify items | Bốn bảng, xem D31 |
| HTTP server | Một writer duy nhất, API và panel | Bind loopback mặc định, token theo máy |
| Panel | Hàng đợi, chi tiết brief, wrap review | Chỉ đọc và chốt |
| MCP bridge | 11 tool cho agent | Agent không giữ token |
| Plugin trong pane | Bind session vào run, pointer, nhắc lúc chạm file | Chạy trong opencode |
| Herdr adapter | Mở pane, kiểm tra dấu hiệu trong herdr app | Lớp mỏng duy nhất dính herdr |
| Skill `work` | Router theo phase cho agent | Xem [docs/skills.md](docs/skills.md) |

Stack: Bun/TypeScript toàn bộ. Schema định nghĩa một lần, suy ra type và JSON schema. Lý do và lựa chọn bị loại ở [docs/decisions.md](docs/decisions.md), D40.

## Luồng một lượt chạy

1. **Seed.** Bạn đặt tên session một dòng, ví dụ `review-pr-12`, hoặc mở brief từ panel.
2. **Briefing.** Agent đọc repo, issue, PR và lessons liên quan, viết brief draft và hỏi tối đa ba câu kèm mặc định. Chưa sửa code.
3. **Gate.** Bạn duyệt trên panel. Server chụp snapshot brief lúc duyệt vào run.
4. **Run.** Tool mở pane trong herdr app chạy opencode, kèm mã run. Plugin trong pane gắn session khi root session nhận prompt đầu tiên.
5. **Làm việc.** Agent sửa code, chạy bằng chứng cho mục verify nhóm agent, ghi journal tại decision point.
6. **Wrap.** Server kiểm tra mọi mục verify có trạng thái cuối và reason hợp lệ. Thiếu thì trả lỗi, agent thông báo cho bạn hội ý thay vì tự điền. Mục nhóm human do bạn chốt trên panel.

Chi tiết từng phase ở [docs/architecture.md](docs/architecture.md) và [docs/skills.md](docs/skills.md).

## Cách làm

Thứ tự này đã chốt ở D36. Mỗi bước có một kiểm chứng riêng; bước sau không bắt đầu khi bước trước chưa xanh.

1. **Store và state machine.** Schema bốn bảng, luật chuyển trạng thái, gate và wrap. Spec bằng `spec-first` trước khi code. Kiểm chứng: test chuyển trạng thái sai bị từ chối, wrap thiếu reason bị từ chối.
2. **MCP và skill router.** 11 tool, skill `work` gồm router, bốn protocol, năm reference, bốn ví dụ. Kiểm chứng: lint skill khớp schema thật.
3. **Skill eval.** Sáu scenario trên máy thật, mỗi scenario chạy ba lần, assert đọc từ store. Kiểm chứng: pass cứng 3/3.
4. **Panel.** Ba màn: hàng đợi, chi tiết brief, wrap review. Kiểm chứng: duyệt gate, chốt mục human, wrap bằng tay trên server thật.

## Ranh giới

- Enforce bằng state machine ở server. Trong phiên chỉ convention và nhắc pointer. Xem D28.
- Chỉ session mở từ runemark mới dùng được. Ngoài herdr app hoặc không qua runemark thì tắt toàn bộ ở giai đoạn đầu. Xem D24 và D25.
- Không lưu version của brief. Brief là current state, lịch sử nằm trong journal và snapshot lúc gate.

## Đọc tiếp

Mục lục ở [docs/index.md](docs/index.md).

- Vì sao bỏ cách làm cũ: [docs/background.md](docs/background.md)
- Quyết định đã chốt: [docs/decisions.md](docs/decisions.md)
- Kiến trúc và user story: [docs/architecture.md](docs/architecture.md)
- Skill và tool: [docs/skills.md](docs/skills.md)
- Câu hỏi chưa quyết: [docs/open-questions.md](docs/open-questions.md)
