---
serve-purpose: Mô tả panel runemark: các màn, tab, thông tin hiển thị, quyền sửa của human và journal ghi lại
status: implemented
decided-by: LeviathanST
decided-on: 2026-12-22
updated-on: 2026-12-22
related-docs:
  - docs/principles.md
  - docs/decisions.md
  - docs/architecture.md
  - docs/specs/state-machine.md
  - docs/specs/store-schema.md
  - docs/specs/wrap-contract-hardening.md
---

# Feature: Panel

## Mục tiêu

Panel là giao diện web local tại `http://127.0.0.1:7878/` để human xem brief, run, journal và sửa dữ liệu cần thiết. Tài liệu này là bản đồ của panel: màn, tab, thông tin hiển thị, thao tác và luật ghi journal. Thao tác panel mới viết tiếp vào đây, không tách file khác.

## Phạm vi

- Trong: màn token, hàng đợi, chi tiết brief, chi tiết run; hiển thị tên project; sửa brief; thêm, sửa, xóa mục verify; unlock; verdict; wrap; route HTTP và journal đi kèm.
- Ngoài: đổi tên hay xóa project, trang quản lý project, UI alias, port panel sang SolidJS, auth ngoài human token, websocket, sửa hoặc xóa journal, đổi `code` của verify item, sửa metadata của run, nút abandon run trên panel.

## Mô hình dữ liệu

- `projects` thêm cột `name TEXT NOT NULL DEFAULT ''` ở migration v5. Tên không unique và không tham gia resolve project. Cột `name` thuộc schema store, nên implementation cập nhật [store-schema.md](../specs/store-schema.md).
- Migration v5 điền `name` cho row cũ từ `canonical_remote`: bỏ tiền tố `local:` và lấy basename đường dẫn với remote local; bỏ đuôi `.git` và lấy đoạn cuối với remote URL hoặc SCP; nếu rỗng thì giữ `canonical_remote`. Hàm thuần `defaultProjectName(remote)` sở hữu quy tắc này.
- Verify item dùng các cột sẵn có của `verify_items`: `code`, `group_name`, `text`, `state`, `evidence`, `reason`, `locked_at`, `updated_at`. Không thêm bảng hay cột mới cho verify.
- `code` của verify item bất biến. `group` chỉ nhận `agent` hoặc `human`. Item đang `chờ-human` không đổi sang group `agent` được.
- Không thêm journal type. Journal row của thao tác sửa trên panel có `origin=human`:
  - `verify_changed`: `why` là reason human nhập, `evidence` là JSON `{ itemId, to }`.
  - `verify_unlocked`: `decision` là reason human nhập, `evidence` là JSON `{ itemId }`.
  - `brief_changed` cho sửa brief: `decision` là reason, `evidence` là JSON `{ fields }`.
  - `brief_changed` cho thêm verify: `decision` là reason, `evidence` là JSON `{ action: "verify_added", itemId, code, group }`.
  - `brief_changed` cho sửa định nghĩa verify: `decision` là reason, `evidence` là JSON `{ action: "verify_edited", itemId, fields }`.
  - `brief_changed` cho xóa verify: `decision` là reason, `evidence` là JSON `{ action: "verify_deleted", itemId, code }`.

## Các màn và tab

### Màn token

- Panel đọc token human từ localStorage key `runemark-token`; nếu chưa có thì đọc query `?token=`.
- Form nhập token human, nút `Lưu token` gọi `GET /api/state`. Token trả 401 thì panel xóa token đã lưu và hiện lỗi kiểm tra `~/.local/share/runemark/human.token`.

### Màn hàng đợi

- Gọi `GET /api/state` và `GET /api/projects`; panel map `projectId` sang `project.name`.
- Mỗi card brief hiện `task`, `why`, tên project, `slug`, `updatedAt`, chip `status`. Bấm card mở màn chi tiết brief.
- Sidebar `Tổng quan` hiện số brief trong hàng đợi.
- Hàng đợi có project không tìm thấy trong `/api/projects` thì hiện `projectId` thay cho tên.

### Màn chi tiết brief

- Header hiện tag `slug`, tag `status`, tên project, thời gian `updatedAt` và `readyAt`, tiêu đề `task`, mô tả `why`.
- Tab `Tiêu chí` (`verify`): danh sách verify item theo thứ tự `code` tăng dần. Mỗi item hiện `code`, `text`, `group`, chip `state`, `updatedAt`, `evidence`, `reason`, badge khóa khi `lockedAt` khác null.
- Tab `Lượt chạy` (`runs`): card run gồm `attempt`, `branch`, `id`, `startedAt`, nhãn outcome; bấm card mở màn chi tiết run.
- Tab `Quyết định` (`journal`): bộ lọc `Tất cả`, `Quyết định`, `Hành động`, `Lỗi` kèm số đếm; mỗi card hiện chip `type`, chip `origin`, thời gian, tiêu đề, `why`, `rejected`, `evidence`, `refs`, `stale`.
- Tab `Thông tin brief` (`info`): hiện `slug`, `status`, tên project, `projectId`, `context`, `out`, `open`, `createdAt`, `updatedAt`, `readyAt`, `id`; có form sửa brief.
- Sidebar gồm tab có số đếm và các nút `Duyệt brief` khi brief `draft`, `Bỏ brief`, `Về hàng đợi`.

### Màn chi tiết run

- Header hiện chip `slug`, chip `Attempt #`, chip outcome, thời gian `startedAt` và `wrappedAt`, `task` và `why` từ `briefSnapshot`, `branch` và `cwd`.
- Tab `Tiêu chí`: cùng nội dung item với tab verify của brief. Khi run đóng, tab này chỉ đọc.
- Tab `Quyết định`: journal của riêng run, cùng bộ lọc và card với journal brief.
- Tab `Run & Session`: hiện `run.id`, `attempt`, `outcome`, `branch`, `cwd`, `host`, `startedAt`, `wrappedAt`, `verifyStates`, nhãn `briefSnapshot`, danh sách session gồm `opencodeSessionId`, `attachedAt`, `hostRef`, hoặc dòng `chưa có`.
- Sidebar wrap: run đã đóng thì hiện `wrappedAt`; run đang mở thì có checkbox `Không có quyết định đáng ghi` (`declareEmpty`) và nút `Đóng run`. Lỗi wrap hiện issue list trong error block. Nút `Quay lại brief` mở brief của run.

## Luật sửa dữ liệu trên panel

1. Mọi thao tác sửa của human trên panel gửi `reason` khác rỗng: sửa brief, thêm, sửa, xóa mục verify, đổi state, evidence, reason, và unlock. Panel chặn tại client khi reason rỗng; server cũng từ chối `reason_required` và không đổi dữ liệu, không ghi journal.
2. Mọi thao tác sửa thành công ghi journal `origin=human` với reason trong `decision` hoặc `why` theo bảng ở Mô hình dữ liệu. Journal không sửa và không xóa.
3. Mục verify đang khóa từ chối mọi sửa state, evidence, reason, `text`, `group` và xóa cho tới khi human unlock. Unlock cần reason và ghi `verify_unlocked`.
4. Brief `dropped` từ chối mọi sửa brief và sửa verify.
5. Brief `draft`: sửa giữ `draft`, vẫn ghi journal.
6. Brief `ready` và không có run active: sửa brief hoặc verify đưa brief về `draft` với `ready_at` null.
7. Brief có run active: sửa brief hoặc verify giữ brief `ready`, không đổi `brief_snapshot` của run. `pointerForRun` thấy khác snapshot thì thêm dòng `Brief changed after gate: escalate material changes to the human before continuing.`
8. `POST /api/verify/:id` từ human bắt buộc `reason` khác rỗng và theo `HUMAN_TRANSITIONS` hiện có; evidence vẫn bắt buộc cho `đạt` và `chưa-đạt`. Agent giữ luật cũ của mình.
9. Panel hiện control sửa state, evidence, reason chỉ khi run đang mở. Form sửa brief, sửa định nghĩa, thêm và xóa verify hiện theo trạng thái brief và quyền human.
10. Phía agent không đổi: không có MCP tool sửa định nghĩa, thêm, xóa hay unlock verify. Agent xin human sửa qua lỗi `needs_user` hoặc báo trực tiếp.

## Hợp đồng API / interface

- `GET /api/projects`: mỗi project có `name`.
- `POST /api/projects`: nhận `{ remote, rootCommit?, name? }`; thiếu `name` thì dùng `defaultProjectName(remote)`.
- `runemark project create --name <name>`: truyền `name`; thiếu `--name` thì không gửi `name`.
- `runemark open`: tạo project mới với `name = basename(cwd)`; project đã có giữ nguyên `name`.
- `POST /api/briefs/:id/edit`: human-only, body gồm các trường cần sửa trong `slug`, `task`, `why`, `context`, `out`, `open` và `reason`; gọi `editBriefByHuman`.
- `POST /api/briefs/:id/verify`: human-only, body `{ code, group, text, reason }`; gọi `addVerifyItem`. Mã trùng trong brief trả `verify_code_duplicate`.
- `POST /api/verify/:id/edit`: human-only, body `{ text?, group?, reason }`; gọi `editVerifyDefinition`. Thiếu cả `text` lẫn `group` bị từ chối; giá trị trùng hiện tại thì trả item hiện tại, không ghi journal.
- `DELETE /api/verify/:id`: human-only, body `{ reason }`; gọi `deleteVerifyItem`.
- `POST /api/verify/:id`: human token cần `reason`; gọi `transitionVerify`.
- `POST /api/verify/:id/unlock`: human-only, body `{ reason }`; gọi `unlockVerifyItem`.
- `POST /api/briefs/:id/approve`, `POST /api/briefs/:id/drop`, `POST /api/runs/:id/wrap`, `DELETE /api/briefs/:id`: giữ contract hiện có.
- Panel không thêm route riêng; mọi thao tác đi qua các route trên bằng human token.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
| --- | --- | --- |
| `AC-1` | Migration v5 thêm `projects.name`, backfill đúng tên cho remote local, URL, SCP; `createProject` lưu `name` gửi lên hoặc suy từ remote; hai project trùng tên được chấp nhận | `bun test test/store/migrations.test.ts` và `bun test test/store/projects.test.ts` |
| `AC-2` | `POST /api/projects` nhận `name`, `GET /api/projects` trả `name`; `runemark project create --name` ghi tên đó; `runemark open` tạo project mới với `name=basename(cwd)` và project đã có giữ nguyên `name` | `bun test test/server/api.test.ts` và bước thủ công: tạo project bằng `runemark project create --remote github.com/demo/app --name "Demo app"`, rồi chạy `runemark open` trong `/tmp/opencode/runemark-demo`, xem `GET /api/projects` |
| `AC-3` | Panel hiện tên project ở card hàng đợi và tab `Thông tin brief`; project không có trong map hiện `projectId` | Bước thủ công: tạo hai project name `alpha`, `beta` cùng hai brief, mở `http://127.0.0.1:7878/`, hàng đợi hiện `alpha` và `beta`, mở brief thấy đúng tên project |
| `AC-4` | Màn brief có đủ tab `Tiêu chí`, `Lượt chạy`, `Quyết định`, `Thông tin brief` với thông tin đã liệt kê; màn run có đủ tab `Tiêu chí`, `Quyết định`, `Run & Session` cùng sidebar wrap | Bước thủ công: mở một brief và một run trên panel, đối chiếu từng mục với mục `Các màn và tab` |
| `AC-5` | Mọi route sửa của human thiếu `reason` trả `reason_required`, không đổi dữ liệu và không ghi journal; agent token trên route human-only trả `human_only` | `bun test test/state/panel-edit.test.ts` và `bun test test/server/api.test.ts` |
| `AC-6` | Mục khóa từ chối sửa state, evidence, reason, `text`, `group` và xóa cho tới khi human unlock kèm reason; unlock xóa `locked_at` và ghi `verify_unlocked` | `bun test test/state/panel-edit.test.ts` |
| `AC-7` | Human sửa state, evidence, reason của mục group agent theo `HUMAN_TRANSITIONS` thành công, journal là `verify_changed` origin human với `why` là reason; agent vẫn bị luật cũ giới hạn | `bun test test/state/panel-edit.test.ts` |
| `AC-8` | Human sửa `text`/`group` qua route edit thành công, `code` không đổi; `text` rỗng bị từ chối; đổi `chờ-human` sang `agent` bị từ chối `invalid_group_state`; journal là `brief_changed` với `action=verify_edited` | `bun test test/state/panel-edit.test.ts` |
| `AC-9` | Human thêm verify item có reason thành công và ghi `brief_changed` với `action=verify_added`; mã trùng bị từ chối `verify_code_duplicate` | `bun test test/state/panel-edit.test.ts` |
| `AC-10` | Human xóa verify item có reason thành công và ghi `brief_changed` với `action=verify_deleted`; item khóa bị từ chối tới khi unlock | `bun test test/state/panel-edit.test.ts` |
| `AC-11` | Human sửa brief có reason thành công và ghi `brief_changed`; draft giữ draft; ready không active về draft; active giữ ready, snapshot không đổi và `pointerForRun` có dòng `Brief changed after gate` | `bun test test/state/panel-edit.test.ts` và `bun test test/pointer.test.ts` |
| `AC-12` | Panel hiện badge khóa, nút Unlock có reason, form sửa brief, form sửa state, evidence, reason, form sửa `text`, `group`, form thêm và nút xóa verify; lưu thành công tải lại dữ liệu mới; run đã đóng chỉ đọc ở tab `Tiêu chí` | Bước thủ công: mở brief có mục group `agent` đang khóa, unlock với reason `unlock de sua`, sửa `text` thành `moi`, thêm mục `V9`, xóa `V9`, sửa brief context, mỗi lần bấm lưu đều thấy giá trị mới và journal có entry tương ứng |

## Câu hỏi mở

- Có cần thêm đổi tên project và nút abandon run trên panel không? Nếu có thì thêm `UC` và `AC` mới vào tài liệu này.
