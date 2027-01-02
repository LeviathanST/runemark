---
serve-purpose: Project đi qua những milestone nào, mốc nào chứng minh giá trị lõi, và đóng mỗi mốc bằng bằng chứng gì
status: implemented
updated-on: 2026-12-31
related-docs:
  - RECIPE.md
  - docs/decisions.md
  - docs/specs/store-schema.md
  - docs/specs/state-machine.md
  - docs/features/panel.md
---

# Roadmap: runemark

runemark lưu ý định công việc thành brief được human duyệt trước, ghi quyết định trong lúc làm, và cho human chấm cuối ở wrap, để agent sau đọc lại không phải mô tả lại từ đầu. Người dùng đích hiện tại là tác giả, một người trên một máy. Mốc đầu tiên chứng minh giá trị lõi bằng một vòng khép kín từ seed tới wrap, có human chốt ở hai đầu.

## MVP

- Người dùng đích: LeviathanST, một mình, trên một máy, làm việc trong OpenCode.
- Kết quả phải chứng minh: một brief đi trọn vòng seed, duyệt gate, chạy trong pane, ghi journal, wrap có chốt của human, và run đóng được bằng bằng chứng trên panel.
- Ngoài MVP: export và backup, tìm kiếm toàn cục, nhắc đúng lúc chạm file, notification, multi-machine transport, host Ghostty, skill riêng cho reviewer.

## Lộ trình

```mermaid
timeline
    title runemark
    MS-1 : Store và state machine : Test xanh theo hai spec đã duyệt
    MS-2 : MCP, skill và plugin : Một vòng seed tới wrap chạy tay được
    MS-3 : Skill eval : Bảy scenario pass cứng 3/3
    MS-4 : Panel : Duyệt gate, chốt human, wrap trên server thật
```

## Milestone

### [x] MS-1: Store và state machine

- Kết quả: Server giữ được brief, run, journal và verify trong SQLite, và từ chối mọi chuyển trạng thái trái luật.
- Có gì: [specs/store-schema.md](specs/store-schema.md) và [specs/state-machine.md](specs/state-machine.md), cả hai đã `implemented`.
- Ngoài: HTTP route, MCP tool, plugin, panel. Không có giao diện nào ở mốc này.
- Cổng thoát: toàn bộ `AC-1` đến `AC-11` của spec store và `AC-1` đến `AC-14` của spec state machine có test chạy xanh; commit subject của phần implement trích các `AC-n` tương ứng.
- Phụ thuộc: hai spec đã duyệt.
- Câu hỏi mở: giới hạn số vòng wrap bị từ chối và ngưỡng run treo.

### [x] MS-2: MCP, skill và plugin

- Kết quả: Một vòng từ seed tới wrap chạy tay được trong OpenCode, với agent gọi tool qua MCP và plugin gắn session vào run.
- Có gì: skill `work` cùng router và reference theo [skills.md](skills.md), 11 tool MCP, plugin trong pane bind session và chèn pointer.
- Ngoài: eval tự động, panel. Chưa có giao diện human.
- Cổng thoát: lint skill khớp schema thật xanh; một lượt chạy tay ghi đủ `run_started`, `session_attached`, một journal entry và `run_wrapped` trong store.
- Phụ thuộc: MS-1 đóng.
- Câu hỏi mở: ngôn ngữ skill, câu lỗi wrap có khiến agent bịa không.

### [x] MS-3: Skill eval

- Kết quả: Sáu hành vi sống còn của skill được chứng minh bằng model thật, không phải bằng đọc skill.
- Có gì: bảy scenario ở [skills.md](skills.md), gồm `context-awareness`, chạy trên server thật, MCP thật, skill thật.
- Ngoài: mở rộng bộ eval, chấm chất lượng câu hỏi bằng judge.
- Cổng thoát: cả bảy scenario pass cứng 3/3 lần chạy; kết quả ghi kèm model và ngày.
- Phụ thuộc: MS-2 đóng.
- Câu hỏi mở: model nào dùng làm mốc, và có cần chạy thêm một model đắt hơn không.

### [x] MS-4: Panel

- Kết quả: Human duyệt gate, chốt mục human, review wrap và sửa dữ liệu trên panel, không phải qua chat.
- Có gì: các màn theo [features/panel.md](features/panel.md), quyền panel tách khỏi token agent theo D28.
- Ngoài: tìm kiếm toàn cục, export.
- Cổng thoát: duyệt gate, chốt một mục human và wrap một run thật trên server thật, mỗi thao tác có bằng chứng trong store.
- Phụ thuộc: MS-3 xanh, theo D36.
- Câu hỏi mở: chưa có.

## Sau MVP

- **Chọn session hoặc host khi mở lại brief:** thêm option tạo session mới hoặc mở brief trên host mới thay vì luôn resume session gần nhất trên host cũ. Hiện `runemark open` mở lại session đã lưu gần nhất của brief; chỉ `--takeover` khi session cũ còn live mới tạo session mới.
- **Host thứ hai:** DSH/dsh-tui làm host ngang OpenCode, xem issue #20.

## Đã bỏ

Không có.
