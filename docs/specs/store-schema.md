---
serve-purpose: Định nghĩa schema SQLite của store runemark để implement và test bám theo
status: implemented
decided-by: LeviathanST
decided-on: 2026-12-14
updated-on: 2026-12-30
related-docs:
  - RECIPE.md
  - docs/decisions.md
  - docs/architecture.md
---

# Feature: Store schema

## Mục tiêu

Store là nguồn sự thật duy nhất của runemark: brief, run, journal, verify items và phiên bàn luận đều nằm ở đây, không nằm trong file của repo người dùng. Spec này chốt cấu trúc đó để bước code đầu tiên không tự ý đổi hình dạng dữ liệu.

## Phạm vi

- Trong: mười bốn bảng gồm projects, project_aliases, briefs, runs, run_sessions, agent_sessions, journal, journal_anchors, verify_items, machines, comment_sessions, brief_comments, comment_mentions, comment_session_events; khóa ngoại, unique, index; cơ chế migration đi tới; quy tắc purge.
- Ngoài: HTTP route, MCP tool, plugin, panel. Các tầng đó thuộc spec sau.
- Ngoài: export và backup. Chỉ chốt chỗ dữ liệu nằm, chưa chốt cách sao lưu.

## Mô hình dữ liệu

| Bảng | Trường chính | Ràng buộc |
|---|---|---|
| `projects` | `id`, `name`, `canonical_remote`, `root_commit`, `created_at`, `updated_at` | `canonical_remote` unique; `name` không unique, mặc định suy từ `canonical_remote` |
| `project_aliases` | `project_id`, `remote_url`, `created_at` | `remote_url` unique |
| `briefs` | `id`, `project_id`, `slug`, `status`, `task`, `why`, `context`, `out`, `open`, `created_at`, `updated_at`, `ready_at`, `submitted_at` | unique(`project_id`, `slug`); status là `draft`, `ready`, `dropped`, `done`; `submitted_at` nullable, đặt bởi `brief_submit` hoặc `approveBrief`; review state `new`/`submitted`/`changed` suy từ `submitted_at` và `updated_at` |
| `runs` | `id`, `brief_id`, `attempt`, `brief_snapshot`, `verify_states`, `started_at`, `wrapped_at`, `outcome`, `cwd`, `branch`, `host`, `machine_id` | unique(`brief_id`, `attempt`); `brief_snapshot` là JSON chụp nội dung brief đã duyệt; `verify_states` là JSON chụp lúc wrap, null cho tới khi wrap |
| `run_sessions` | `run_id`, `opencode_session_id`, `host_ref`, `attached_at` | primary key(`run_id`, `opencode_session_id`) |
| `agent_sessions` | `session_key`, `session_id`, `host_ref`, `project_id`, `brief_id`, `attached_at`, `last_seen_at` | primary key(`session_key`); `session_id` nullable; unique(`host_ref`, `session_id`); index(`brief_id`), index(`last_seen_at`); `brief_id` nullable, FK briefs; `session_key` là capability do `runemark open` reserve |
| `journal` | `id`, `project_id`, `brief_id`, `run_id`, `type`, `origin`, `refs`, `decision`, `why`, `rejected`, `evidence`, `created_at` | đúng một trong `brief_id` hoặc `project_id`; `refs` là mảng chuỗi; entry của agent bắt buộc `decision` và `why`; type `decision` bắt buộc thêm `rejected` |
| `journal_anchors` | `journal_id`, `ref`, `path`, `hash`, `exists_at_write`, `created_at`, `excerpt`, `excerpt_line` | primary key(`journal_id`, `ref`); `hash` là sha256 của file lúc ghi entry, null nếu file không đọc được; `excerpt` là đúng dòng được nhắc cho ref dạng `path:line` (tối đa 1024 ký tự), null cho ref `path` và khi không đọc được file; `excerpt_line` là số dòng đó; xoá theo journal row |
| `verify_items` | `id`, `brief_id`, `code`, `group`, `text`, `state`, `evidence`, `reason`, `locked_at`, `updated_at` | unique(`brief_id`, `code`); group là `agent` hoặc `human`; state theo enum ở spec state-machine; `locked_at` null khi không khóa |
| `machines` | `id`, `label`, `token_hash`, `role`, `created_at`, `revoked_at` | `token_hash` unique; role là `human` hoặc `agent` |
| `comment_sessions` | `id`, `brief_id`, `field`, `verify_item_id`, `title`, `status`, `created_at`, `updated_at` | đúng một trong `field` hoặc `verify_item_id`; status là `open` hoặc `closed`; một component có nhiều phiên |
| `brief_comments` | `id`, `session_id`, `quote`, `quote_source`, `body`, `origin`, `created_at` | comment phẳng trong phiên; `origin` là `human` hoặc `agent`; `quote_source` là JSON nguồn quote hoặc rỗng; xóa theo phiên |
| `comment_mentions` | `id`, `comment_id`, `target_comment_id`, `target_session_id` | đúng một trong `target_comment_id` hoặc `target_session_id`; xóa theo comment hoặc đích được nhắc |
| `comment_session_events` | `id`, `session_id`, `type`, `origin`, `detail`, `created_at` | type là `created`, `closed` hoặc `reopened`; `origin` là `human` hoặc `agent` |

Quan hệ:

- Một project có nhiều brief.
- Một brief có nhiều run, verify items, journal rows và phiên bàn luận.
- Một phiên bàn luận có nhiều comment phẳng, nhiều event và nhiều mention; một comment có thể mention nhiều comment hoặc phiên.
- Một run thuộc một brief, gắn được nhiều session qua các lần resume.
- Một project/brief có thể có nhiều `agent_sessions`; row seed briefing có `brief_id` null cho tới khi draft được claim; row live được xác định bởi `last_seen_at` và lease TTL.
- Journal row gắn đúng một chủ: `brief_id` cho event của brief, `project_id` cho event cấp project như alias; gắn `run_id` khi phát sinh trong một run.
- Mỗi ref dạng đường dẫn của journal row có một anchor ghi hash file lúc tạo entry. Ref `path:line` hoặc `path:line:col` còn được chụp đúng dòng đó vào `excerpt` (bất biến). Ref chỉ có `path` không chụp nội dung; đọc lại thì đọc file hiện tại. URL `scheme://` không tính là path.

Ownership ghi: server là writer duy nhất. Panel và MCP bridge đều ghi qua server, không ghi trực tiếp vào DB.

Giới hạn dữ liệu:

- Id của các row sinh bằng UUID v4 qua `randomUUID()`.
- `journal.evidence` và `verify_items.evidence` tối đa 8192 ký tự.
- `journal.refs` tối đa 20 phần tử; mỗi ref tối đa 500 ký tự.
- `journal_anchors.excerpt` là dòng được nhắc, tối đa 1024 ký tự; đọc file theo ref `path` khi xem tối đa 200000 ký tự.
- `brief_snapshot` và `verify_states` lưu trong cột JSON; `verify_states` null cho tới khi wrap.

## Luồng chính

Không có luồng người dùng ở spec này. Store chỉ được đụng qua module nội bộ của server.

## Hợp đồng API / interface

- Module store cung cấp hàm tạo, đọc, liệt kê và purge theo entity.
- Không có hàm sửa hoặc xoá journal row.
- Purge brief là hàm xoá duy nhất chạm vào journal, xoá theo khóa ngoại của brief trong một transaction.

## Migration

- Schema version lưu trong `pragma user_version`.
- Migration áp theo thứ tự tăng dần lúc khởi động, mỗi bước trong một transaction riêng.
- Migration v6 mở `CHECK` của `briefs.status` để nhận `done`; dữ liệu briefs, runs, verify_items và journal giữ nguyên.
- Migration v7 thêm `excerpt` và `excerpt_line` vào `journal_anchors`; anchor cũ để null.
- Migration v8 thêm bốn bảng `comment_sessions`, `brief_comments`, `comment_mentions`, `comment_session_events` cùng index; dữ liệu cũ giữ nguyên. Luật chi tiết ở [brief-comments.md](brief-comments.md).
- Migration v9 thêm `briefs.submitted_at` nullable và bảng `agent_sessions`; brief cũ có `submitted_at` null, không đổi dữ liệu khác. Migration tự kiểm cột và bảng đã tồn tại nên áp được cả với DB đang ở version 8 từ nhánh comments hoặc DB đã có sẵn cột/bảng này.
- Migration v10 thêm cột `quote_source TEXT NOT NULL DEFAULT ''` vào `brief_comments` nếu bảng tồn tại và chưa có cột; row cũ có chuỗi rỗng, không suy lại nguồn.
- Đã áp thì không quay lui tự động. Lý do và cách khôi phục nằm ở backup, thuộc câu hỏi mở bên dưới.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
|---|---|---|
| `AC-1` | DB trống khởi tạo lên schema version 10 gồm đủ mười bốn bảng, các unique đã liệt kê, `briefs.status` nhận `done`, `briefs.submitted_at` nullable, `agent_sessions` có `session_key` và `session_id` nullable, `journal_anchors` có `excerpt`, `excerpt_line`, bốn bảng bàn luận đúng cột và `brief_comments.quote_source` | `bun test test/store/schema.test.ts` và `bun test test/store/migrations.test.ts` |
| `AC-2` | Purge một brief xoá brief đó cùng runs, run_sessions, agent_sessions gắn brief, journal rows, verify items và phiên/comment/mention/event bàn luận của nó, không đụng brief khác | `bun test test/store/purge.test.ts` |
| `AC-3` | Slug trùng trong cùng project bị từ chối, slug khác project được chấp nhận | `bun test test/store/briefs.test.ts` |
| `AC-4` | Hai run của cùng brief không có cùng số `attempt` | `bun test test/store/runs.test.ts` |
| `AC-5` | Journal row thiếu `decision` hoặc `why`, hoặc type `decision` thiếu `rejected`, bị từ chối trước khi ghi | `bun test test/store/journal.test.ts` |
| `AC-6` | `refs` không phải mảng chuỗi bị từ chối trước khi ghi | `bun test test/store/journal.test.ts` |
| `AC-7` | Module store không xuất hàm sửa hay xoá journal row | Kiểm tra surface module trong `test/store/journal.test.ts` |
| `AC-8` | Migration giả lập bước 2 chạy sau bước 1 giữ nguyên dữ liệu cũ; migration lỗi giữa chừng quay lại đúng version trước | `bun test test/store/migrations.test.ts` |
| `AC-9` | Journal row thiếu cả `brief_id` lẫn `project_id`, hoặc có cả hai, bị từ chối trước khi ghi | `bun test test/store/journal-owner.test.ts` |
| `AC-10` | Journal entry có ref đường dẫn ghi anchor hash lúc tạo; đọc lại sau khi file đổi báo `changed`, sau khi file mất báo `missing` | `bun test test/store/anchors.test.ts` |
| `AC-12` | Ref `path:line` chụp excerpt lúc ghi và đọc lại trả đúng đoạn đã chụp dù file đổi sau đó; ref `path` không chụp nội dung, đọc lại trả nội dung file hiện tại; ref không phải path gồm URL không có nội dung | `bun test test/store/anchors.test.ts` |
| `AC-11` | Token máy tra ra đúng role human hoặc agent; token đã revoke không tra được | `bun test test/store/machines.test.ts` |
| `AC-13` | Migration v9 thêm `briefs.submitted_at` null và bảng `agent_sessions`, giữ nguyên dữ liệu cũ, chạy được trên DB version 8 kể cả khi cột/bảng đã tồn tại; migration lỗi giữa chừng quay lại version trước | `bun test test/store/migrations.test.ts` |
| `AC-14` | `agent_sessions` chặn `session_key` trùng, cho nhiều row `session_id` null, chặn trùng `(host_ref, session_id)` khác null, và lưu được `project_id`/`brief_id` | `bun test test/store/schema.test.ts` |
| `AC-15` | Migration v10 thêm `brief_comments.quote_source` mặc định rỗng cho row cũ, bỏ qua an toàn khi bảng `brief_comments` chưa có hoặc cột đã có | `bun test test/store/migrations.test.ts` |

## Câu hỏi mở

- Backup DB: tần suất, nơi lưu, và khôi phục khi migration lỗi. Chưa quyết ở spec này.
