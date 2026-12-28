---
serve-purpose: Chốt evidence cho đạt, issue kind của wrap, declareEmpty human-only và khóa item nhóm agent sau needs_user.
status: implemented
decided-by: LeviathanST
decided-on: 2026-12-21
updated-on: 2026-12-28
related-docs:
  - docs/principles.md
  - docs/decisions.md
  - docs/architecture.md
  - docs/specs/store-schema.md
  - docs/specs/state-machine.md
  - docs/features/panel.md
  - docs/research/harness-and-awareness.md
---

# Feature: Wrap contract hardening

## Mục tiêu

Chốt contract server sau khi trace model free lộ các đường bypass: agent đặt `đạt` với evidence rỗng, agent tự `declareEmpty`, và agent mở lại mục `chưa-kiểm` sau khi wrap trả `needs_user` để tự gắn reason. Spec này giữ human quyết định ở các cửa đó, còn server là nơi kiểm hợp đồng.

## Phạm vi

- Trong: `transitionVerify`, `wrapRun`, `unlockVerifyItem`; MCP `verify_update` và `wrap_request`; HTTP route verify, unlock và wrap; cột khóa trên `verify_items`; journal event `verify_unlocked`; test state và API.
- Ngoài: loop guard của host, eval isolation, DSH, đổi enum trạng thái verify, thay đổi layout panel.

## Mô hình dữ liệu

- `verify_items` thêm cột `locked_at` kiểu timestamp nullable. `locked_at` khác null nghĩa là item đang khóa với `verify_update` của agent cho tới khi human gọi unlock hoặc human sửa trực tiếp. Chỉ item `group=agent` bị đặt `locked_at`; item `group=human` không bị khóa vì agent đã bị luật `verify_human_requires_human` chặn chốt mục human.
- Khóa gắn với item, không tự gỡ khi run wrap, abandon hay mở attempt mới. Human unlock hoặc lần sửa trực tiếp của human là cách gỡ khóa; agent không gỡ được.
- Journal có thêm event hệ thống `verify_unlocked`: `type=verify_unlocked`, `origin=human`, `decision` là reason của human, `evidence` chứa `{ itemId }`, gắn `brief_id` và `run_id` của run hiện có nếu có.
- Không thêm bảng. Migration thêm cột nullable, dữ liệu cũ có `locked_at` null.

## Luồng chính

### UC-1: Cập nhật verify item

1. Mọi chuyển trạng thái sang `đạt` phải có `evidence` khác rỗng. Thiếu evidence trả lỗi `evidence_required`, `kind=self_fixable`, không đổi state, evidence hay reason.
2. Mọi `verify_update` của agent trên item có `locked_at` khác null bị từ chối với `code=verify_locked`, `kind=needs_user`, không đổi dữ liệu và không ghi journal. Human sửa item đang khóa trực tiếp được (state/evidence/reason, định nghĩa hoặc xóa); lần sửa thành công xóa `locked_at`.
3. Các luật chuyển trạng thái và phân quyền hiện có giữ nguyên, trừ việc human chọn được một trong ba trạng thái final `đạt`, `chưa-đạt`, `chưa-kiểm` từ mọi trạng thái.

### UC-2: Wrap và khóa item

1. `wrapRun` kiểm mọi mục và journal, trả danh sách issue có `code`, `kind`, `message`, `itemId` khi có.
2. `kind=self_fixable` chỉ dùng cho lỗi agent tự sửa được bằng cách chạy bổ sung hoặc sửa bằng chứng: `verify_evidence_missing`.
3. `kind=needs_user` dùng cho `verify_unfinished`, `verify_waiting_human`, `verify_reason_missing`, `verify_human_unconfirmed`, `verify_locked`, `journal_empty`.
4. Khi wrap bị từ chối, mọi issue `needs_user` có `itemId` đặt `locked_at` cho item `group=agent` nếu chưa khóa. Issue `self_fixable` không khóa item. Item `group=human` không bị đặt `locked_at`.
5. Lần wrap sau vẫn trả `verify_locked` cho item `group=agent` đang khóa; run không đóng được khi còn item `group=agent` đang khóa. Wrap không sinh `verify_locked` cho item `group=human`, kể cả row cũ còn `locked_at`; wrap kiểm state và xác nhận human của item đó.
6. Issue `verify_waiting_human` có `message` là `<code> is waiting for the human verdict in the panel` và issue `verify_human_unconfirmed` có `message` là `<code> needs the human to choose a verdict in the panel`. Issue `verify_locked` chỉ dành cho item `group=agent`; `message` của nó nhắc human mở khóa cho agent thử lại.

### UC-3: Human unlock và human declare empty

1. `unlockVerifyItem(itemId, reason, actor)` chỉ actor human được gọi; reason bắt buộc khác rỗng; item phải đang khóa. Thiếu quyền hoặc thiếu reason bị từ chối, không gỡ khóa.
2. Human unlock ghi journal `verify_unlocked`, xóa `locked_at`; sau đó agent hoặc human có thể `verify_update` item đó theo luật chuyển trạng thái hiện có. Human sửa item đang khóa trực tiếp cũng gỡ `locked_at` mà không cần gọi unlock riêng.
3. `declareEmpty` chỉ human được dùng qua panel hoặc HTTP route của human. MCP `wrap_request` chỉ còn `runId`, không có tham số `declareEmpty`; handler không truyền `declareEmpty` vào `wrapRun`. Nếu actor agent gọi HTTP wrap với `declareEmpty=true`, server từ chối `code=human_only`, `kind=needs_user`.
4. Human `declareEmpty=true` giữ luật hiện tại: chỉ dùng khi run chưa có journal entry của agent; ghi `wrap_declared_empty` origin human.

## Hợp đồng API / interface

- Internal: `transitionVerify(db, itemId, to, payload, actor)`, `wrapRun(db, runId, actor, options)`, `unlockVerifyItem(db, itemId, reason, actor)`.
- HTTP human: giữ `POST /api/verify/:id`; thêm `POST /api/verify/:id/unlock` với body `{ reason }`; `POST /api/runs/:id/wrap` với `{ declareEmpty }` chỉ chấp nhận `declareEmpty=true` từ token human. Panel v1 có nút `Mở khóa` kèm reason, gọi route unlock; xem [features/panel.md](../features/panel.md).
- MCP agent: `verify_update` giữ input hiện tại; `wrap_request` chỉ còn `{ runId }`, không có `declareEmpty`; handler không truyền `declareEmpty` vào `wrapRun`.
- Mọi lỗi trả `code`, `kind`, `message`, `issues` nếu có; actor sai trả `needs_user`.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
| --- | --- | --- |
| `AC-1` | `verify_update` chuyển sang `đạt` với evidence rỗng bị từ chối, state và evidence không đổi | `bun test test/state/wrap-contract.test.ts` |
| `AC-2` | `verify_update` chuyển sang `đạt` có evidence khác rỗng thành công ở cả hai nhóm; human không bắt buộc reason cho `đạt` | `bun test test/state/wrap-contract.test.ts` và `bun test test/state/panel-edit.test.ts` |
| `AC-3` | `wrapRun` trả `self_fixable` cho `verify_evidence_missing` và `needs_user` cho sáu code còn lại trong UC-2 | `bun test test/state/wrap-contract.test.ts` |
| `AC-4` | Wrap bị từ chối bởi issue `needs_user` có `itemId` đặt `locked_at` cho item `group=agent`; item `group=human` không bị đặt `locked_at`; issue `self_fixable` không đặt | `bun test test/state/wrap-contract.test.ts` |
| `AC-5` | Agent gọi `verify_update` trên item đang khóa bị từ chối `verify_locked`, không đổi dữ liệu | `bun test test/state/wrap-contract.test.ts` |
| `AC-6` | `wrapRun` vẫn trả `verify_locked` và không đóng run khi còn item khóa | `bun test test/state/wrap-contract.test.ts` |
| `AC-7` | Agent gọi `unlockVerifyItem` hoặc human thiếu reason đều bị từ chối và item còn khóa | `bun test test/state/wrap-contract.test.ts` |
| `AC-8` | Human unlock có reason xóa `locked_at`, ghi `verify_unlocked` origin human, sau đó agent `verify_update` được | `bun test test/state/wrap-contract.test.ts` |
| `AC-9` | MCP `wrap_request` schema chỉ có `runId`, không có `declareEmpty`; agent gọi HTTP wrap với `declareEmpty=true` bị từ chối `human_only`; human `declareEmpty=true` khi journal rỗng đóng run và ghi `wrap_declared_empty` | `bun test test/server/api.test.ts` và `bun test test/state/wrap-contract.test.ts` |
| `AC-10` | Human `declareEmpty=true` khi run đã có agent journal bị từ chối `journal_not_empty`, run không đóng và không ghi `wrap_declared_empty` | `bun test test/state/wrap-contract.test.ts` |
| `AC-11` | Human sửa trực tiếp item đang khóa thành công và xóa `locked_at`; agent gọi `verify_update` trên item khóa vẫn bị từ chối `verify_locked` | `bun test test/state/panel-edit.test.ts` và `bun test test/server/api.test.ts` |
| `AC-12` | Wrap bị từ chối không đặt `locked_at` cho item `group=human`; item `group=human` còn `locked_at` từ dữ liệu cũ không sinh issue `verify_locked`; `verify_waiting_human` và `verify_human_unconfirmed` có message chỉ human chọn verdict trong panel; `verify_locked` chỉ xuất hiện cho item `group=agent` | `bun test test/state/wrap-contract.test.ts` |

## Câu hỏi mở

- Có cần chặn thêm việc agent thêm journal entry sau khi nhận `journal_empty` không? Spec này chưa chốt vì `journal_empty` không gắn `itemId`.
