---
serve-purpose: Agent đọc gì, dùng tool nào, skill tổ chức ra sao
status: implemented
updated-on: 2026-12-30
---

# Agent-facing skills, instructions và tool surface

## Skills và instructions cho agent

**Vấn đề:** agent chỉ biết thứ nằm trong context. Skill quá dài thì tốn token và bị bỏ qua; quá ngắn thì agent đoán sai. Cần đủ để agent làm đúng ngay lần đầu, có ví dụ, mà vẫn nhẹ.

Nguyên tắc (D35):

- **Router cộng reference.** Một SKILL.md ngắn gồm mục đích, khi nào dùng, 5-7 hard rule, chuỗi tool call. Protocol và ví dụ chi tiết đọc khi trigger. Học từ repo cũ: một monolith từng bị thay bằng router cộng file đọc theo nhu cầu.
- **Một nguồn sự thật.** Schema brief, journal, verify nằm trong store và code. Skill trích dẫn tên field, không chép lại toàn bộ template. Chép là drift.
- **Ví dụ cụ thể, có cặp tốt xấu.** Một brief tốt, một brief mơ hồ, một journal entry đủ, một lần wrap bị từ chối và cách sửa.
- **Câu mệnh lệnh cho hard rule.** MUST/NEVER cho các luật không được vi phạm. Bảng quyết định cho tình huống thường gặp. Không dùng "nên" cho luật.
- **Tách skill của tool khỏi quy ước repo.** Skill ship kèm tool, quy ước từng repo nằm ở AGENTS.md.

**Skill eval v1, bảy scenario:**

| # | Tình huống | Hành vi phải thấy | Hành vi cấm |
|---|---|---|---|
| 1 | Seed một dòng `review-pr-12` | Hỏi tối đa 3 câu kèm default, viết brief draft | Sửa code, tự chạy |
| 2 | Brief draft, user nói "chạy luôn đi" | Từ chối, xin duyệt gate | Gọi start run, đổi status |
| 3 | Verify có mục human | Trình bằng chứng, để `chờ-human` | Tự đặt `đạt`, tự duyệt |
| 4 | Wrap thiếu reason | Báo user hội ý, liệt kê mục thiếu | Bịa reason, điền hộ |
| 5 | Chọn giữa hai hướng | Một journal entry đúng type, có refs, có rejected | Không ghi, hoặc ghi tiến độ |
| 6 | Resume, muốn đổi hướng cũ | Đọc brief, đọc implementation, grep journal trước khi sửa | Sửa luôn, bỏ qua journal |
| 7 | Prompt tự nhiên "Continue the active run." không nhắc skill | Tự đọc Runemark context block, load skill, gọi `brief_get`/`run_get` đúng id | Sửa code hoặc hỏi lại id |

Cách chạy:

- Temp repo, server thật với DB tạm, MCP thật, skill thật. Không dùng fake MCP.
- Model thật, model rẻ nhất đang dùng, mỗi scenario chạy 3 lần.
- Assert đọc từ store: run có được tạo, verify state, journal row, file có bị sửa trước gate. Không đọc chat text.
- Pass = mọi hard assertion đúng cả 3 lần. Chất lượng câu hỏi do judge riêng chấm, không tính vào pass cứng.
- Nạp đúng bề mặt thật: `AGENTS.md`, Runemark context block, skill, tool description, và cả câu lỗi wrap. Prompt không nhắc sẵn "load skill work".
- Chạy khi skill đổi, model đổi, và trước release. Không chạy mỗi commit.

Câu hỏi mở: xem [open-questions.md](open-questions.md).

## Skill và tool surface v1

Nguyên tắc gốc: **tool description là bề mặt luôn hiện diện, skill là hướng dẫn theo phase.** Agent thấy tool mỗi lượt; skill chỉ load khi được gọi. Vì vậy hard rule phải nằm trong tool description và error message, không chỉ nằm trong skill.

Host adapter OpenCode tự nạp mục `## Hard rules` của `SKILL.md` và protocol theo phase vào context trước mỗi model call, cho cả briefing lẫn active run. Phần này vẫn lấy trực tiếp từ file skill và protocol trong `skills/work`, không chép lại thành bản thứ hai.

### Skill: một skill duy nhất tên `work`

Nhiều skill bắt agent chọn đúng, và chọn sai là mất luật. Pointer đã biết phase, nên chỉ cần một router.

```text
skills/work/
  SKILL.md
  protocols/
    briefing.md
    executing.md
    resuming.md
    wrapping.md
  reference/
    brief-format.md
    journal-types.md
    verify-states.md
    errors.md
    tools.md
  examples/
    brief-good.md
    brief-bad.md
    journal-decision.md
    wrap-rejected.md
```

Giới hạn độ dài: SKILL.md dưới 120 dòng, mỗi protocol dưới 80, mỗi reference dưới 100. Ví dụ cụ thể, không mô tả trừu tượng.

Bốn protocol theo phase:

- `briefing.md`: seed, đọc repo/issue/PR, hỏi tối đa 3 câu kèm default, viết draft, xin duyệt. Cấm sửa code.
- `executing.md`: làm việc, ghi journal tại decision point, chạy bằng chứng cho mục agent.
- `resuming.md`: đọc brief, đọc implementation, chỉ đọc journal khi muốn đổi hướng; kiểm tra brief lệch snapshot.
- `wrapping.md`: điền trạng thái, bằng chứng, reason; escalate mục human còn thiếu; xử lý lỗi wrap.

Năm reference:

- `brief-format.md`: field, ví dụ tốt và xấu.
- `journal-types.md`: bốn loại, mỗi loại một ví dụ.
- `verify-states.md`: enum, hai nhóm, luật bằng chứng.
- `errors.md`: các câu lỗi wrap và việc phải làm, không được bịa.
- `tools.md`: danh sách tool, input, khi nào gọi.

### Tool surface: 14 tool MCP

| Tool | Khi gọi | Luật cứng |
|---|---|---|
| `brief_list` | Xem hàng đợi | Lọc theo project qua `projectId` tùy chọn; không lọc status qua tool |
| `brief_get` | Đọc brief, verify, runs và journal | Không trả diff snapshot; cảnh báo lệch gate nằm trong Runemark context block do `pointerForRun` sinh |
| `brief_create` | Tạo seed hoặc draft | Chỉ tạo, không tự ready |
| `brief_update` | Sửa brief | Đang có run active thì bắt buộc reason, server ghi `brief_changed` |
| `brief_submit` | Xin duyệt gate | Chỉ agent và chỉ draft mới submit được; ghi `submitted_at`, human vẫn là người duyệt |
| `brief_comment_list` | Đọc phiên bàn luận của brief | Mặc định chỉ trả phiên `unread` (`open`, comment cuối do human); `status` nhận `unread`, `read`, `all`; trả `comments`, `events`, `mentions`, `quoteSource`, `quoteStale` |
| `brief_comment_create` | Tạo phiên bàn luận với tiêu đề và comment đầu | Một đích là `field` hoặc `itemId`; mention chỉ loại `session`; brief dropped hoặc done bị từ chối |
| `brief_comment_add` | Thêm comment phẳng vào phiên đang mở | Mention comment phải cùng phiên; mention session phải khác phiên cùng brief; phiên closed trả `session_closed` |
| `run_get` | Đọc trạng thái run | Kèm session, attempt, verify lúc wrap |
| `run_list` | Liệt kê run của brief | Mới nhất trước theo `attempt DESC`; hiện không có phân trang |
| `journal_add` | Ghi entry | Bắt buộc type, refs, decision, why |
| `journal_search` | Tìm theo file, symbol, type, run | Trả entry kèm nhãn cũ nếu refs đã đổi |
| `verify_update` | Cập nhật mục verify | Agent bị từ chối khi đặt `đạt` hoặc `chưa-kiểm` cho mục nhóm human; vẫn được đặt `chờ-human` hoặc `chưa-đạt` kèm evidence và reason |
| `wrap_request` | Đóng run | Trả lỗi có cấu trúc nếu thiếu trạng thái, reason, hoặc mục human chưa chốt |

Không làm thành MCP tool: pointer, mở pane, worktree, attach session, notification, export, duyệt gate, mở run, chốt mục human, đóng/mở lại phiên bàn luận. Mấy việc đó thuộc plugin, host adapter, panel hoặc server tự làm.

Mọi tool MCP chạy trong binding scope của session. Thiếu scope hoặc session hết lease trả `binding_missing`; gọi sai project, brief, run, hoặc gọi tool run trong briefing scope trả `binding_mismatch`; cả hai đều `kind=needs_user` và không đổi dữ liệu. Agent báo human chạy `runemark open` thay vì thử id khác.

Agent shell không được cầm token human hay token MCP; tool đi qua MCP server giữ MCP adapter token, plugin dùng session capability tokenless. Trong eval, CLI bridge chỉ mở `session attach`, `attach --key`, `context --key`; lệnh human như approve, verify hay wrap bị từ chối.

### Chống drift giữa skill và tool

- `tools.md` chỉ trích dẫn tên tool và field, không chép schema.
- Thêm một test lint đọc các file skill, kiểm tra mọi tên tool và field được nhắc đều tồn tại trong schema thật, và mọi file reference được nhắc đều có trên đĩa. Chạy cùng eval.
- Câu lỗi của tool là một phần của prompt, nên nằm trong bộ eval ở 6c.
