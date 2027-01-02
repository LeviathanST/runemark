---
serve-purpose: Mô tả panel runemark: các màn, tab, thông tin hiển thị, quyền sửa của human và journal ghi lại
status: implemented
decided-by: LeviathanST
decided-on: 2026-12-22
updated-on: 2027-01-01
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

Panel là giao diện web local tại `http://127.0.0.1:7878/` để human xem brief, run, journal và sửa dữ liệu cần thiết. Panel là bề mặt monitor và dashboard của runemark; TUI trên CLI chỉ xử lý các việc liên quan terminal như `runemark open`, `setup`, `doctor` và không thay thế panel. Tài liệu này là bản đồ của panel: màn, tab, thông tin hiển thị, thao tác và luật ghi journal. Thao tác panel mới viết tiếp vào đây, không tách file khác.

## Phạm vi

- Trong: màn token, hàng đợi, chi tiết brief, chi tiết run; bố cục Khung; modal thông tin brief render Markdown; menu cỡ chữ; hiển thị tên project; sửa brief; thêm, sửa, xóa mục verify; unlock; verdict; wrap; đánh dấu brief done; route HTTP và journal đi kèm.
- Ngoài: đổi tên hay xóa project, trang quản lý project, UI alias, port panel sang SolidJS hay framework cần build step, auth ngoài human token, websocket, sửa hoặc xóa journal, đổi `code` của verify item, sửa metadata của run, nút abandon run trên panel, thanh demo và dữ liệu mẫu của bản mock, lưu state ngoài localStorage.

## Mô hình dữ liệu

- `projects` thêm cột `name TEXT NOT NULL DEFAULT ''` ở migration v5. Tên không unique và không tham gia resolve project. Cột `name` thuộc schema store, nên implementation cập nhật [store-schema.md](../specs/store-schema.md).
- Migration v5 điền `name` cho row cũ từ `canonical_remote`: bỏ tiền tố `local:` và lấy basename đường dẫn với remote local; bỏ đuôi `.git` và lấy đoạn cuối với remote URL hoặc SCP; nếu rỗng thì giữ `canonical_remote`. Hàm thuần `defaultProjectName(remote)` sở hữu quy tắc này.
- Verify item dùng các cột sẵn có của `verify_items`: `code`, `group_name`, `text`, `state`, `evidence`, `reason`, `locked_at`, `updated_at`. Không thêm bảng hay cột mới cho verify.
- `code` của verify item bất biến. `group` chỉ nhận `agent` hoặc `human`. Item đang `chờ-human` không đổi sang group `agent` được.
- Brief có thêm trạng thái `done`. Brief chỉ được đánh dấu done từ `ready`, khi có ít nhất 1 run và mọi run đều có `outcome=wrapped`; run `abandoned` chặn điều kiện này. Brief `done` là read-only và không tạo run mới.
- Không thêm journal type. Journal row của thao tác sửa trên panel có `origin=human`:
  - `verify_changed`: `why` là reason human nhập nếu có, `evidence` là JSON `{ itemId, to }`.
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
- Mỗi card brief hiện tên project, chip `status`, `task`, `slug`, `updatedAt` và badge `N phiên mở` khi brief có phiên bàn luận đang mở. Bấm card mở màn chi tiết brief.
- Màn hàng đợi không có rail trái; danh sách brief nằm ở các card giữa trang.
- Cột phải `Tổng quan` hiện số brief, số project, số brief `ready` và số brief `draft`.
- Hàng đợi có project không tìm thấy trong `/api/projects` thì hiện `projectId` thay cho tên.

### Màn chi tiết brief

- Header gộp một dòng gồm nút `Về hàng đợi`, tên session `slug` cùng nút mũi tên mở modal thông tin brief, nút hành động (`Duyệt brief` khi brief `draft`, `Done` khi brief `ready` có ít nhất 1 run và mọi run `outcome=wrapped`, `Bỏ brief` khi brief chưa `done`), và chip `status`. Brief `done` ẩn nút sửa, duyệt, bỏ.
- Tab dọc gồm `Tiêu chí` (`verify`, kèm số item), `Lượt chạy` (`runs`, kèm số run), `Quyết định` (`journal`, kèm số entry), `Nhận xét` (`comments`, kèm số phiên đang mở), `Thông tin brief` (`info`).
- Tab `Tiêu chí`: danh sách verify item theo thứ tự `code` tăng dần. Mỗi item hiện `code`, `text`, `group`, chip `state`, `updatedAt`, `evidence`, `reason`, badge khóa khi `lockedAt` khác null. Khi run đang mở, mỗi item có các nút chuyển nhanh `Đạt`, `Chưa đạt`, `Chưa kiểm`; bấm một nút mở popup chỉ với ô bắt buộc của trạng thái đích (`Đạt`: evidence; `Chưa đạt`: evidence và reason; `Chưa kiểm`: reason) rồi `Lưu kết quả` hoặc `Hủy`. Item đã có trạng thái cuối có thêm nút `Sửa` mở panel sửa kết quả inline (trạng thái, evidence, reason) với nút `Lưu kết quả` và `Hủy`; nút `Lưu kết quả` không hiện sẵn trên card khi chưa bấm `Sửa`. Mục `group=human` ở state `chưa-làm` hoặc `chờ-human` luôn hiện badge `cần bạn chốt`, kể cả khi còn `lockedAt` từ dữ liệu cũ; mục `group=human` không hiện nút `Mở khóa`.
- Tab `Lượt chạy`: card run gồm `attempt`, `branch`, `id`, `startedAt`, nhãn outcome; bấm card mở màn chi tiết run.
- Tab `Nhận xét`: inbox các phiên bàn luận của brief, lọc `Tất cả`, `Đang mở`, `Đã đóng`; card hiện đích (field hoặc mã verify), tiêu đề phiên, chip trạng thái, số bình luận, cập nhật và nút `Mở phiên`. Không có form tạo comment trong tab.
- Thanh topbar có một nút chat duy nhất ở góc phải cạnh nút `T` và token, chỉ hiện ở màn brief và run, kèm badge tổng số phiên đang mở của brief. Bấm nút vào chế độ chọn component: hiện thanh nhắc trong vùng nội dung, highlight field trong modal thông tin brief và card verify item là đích chọn được; đích có phiên đang mở hiện badge `N phiên mở`; bấm một đích mở modal tạo phiên gắn component đó, hoặc mở phiên đọc khi brief `dropped`/`done`. Esc, click ra ngoài hoặc đóng modal thoát chế độ chọn. Không có nút chat trên từng component. Form tạo và composer không có ô nhập quote; bôi đen text trong verify text, nội dung field hoặc container component tạo chip quote kèm nguồn và nút bỏ. Comment có quote hiện nguồn component (`Trường <field>` hoặc mã verify); quote cũ không có nguồn hiển thị trống nguồn và không bấm được. Bấm quote có nguồn mở tab mới tới component đích, cuộn tới đoạn trích và tô nền; nếu quote stale hoặc không tìm thấy đoạn thì cuộn tới component, chớp và hiện banner cảnh báo nội dung đích của component đã thay đổi. Modal hai cột có danh sách phiên, mặc định form `Tạo bàn luận` hoặc chuyển sang thread khi chọn phiên; thread có tiêu đề, chip `open`/`closed`, menu `...` để `Đóng phiên` hoặc `Mở lại`, container component gọn kèm `Xem ↗` mở component trong tab mới, timeline gồm comment phẳng và event `created`/`closed`/`reopened`, nút `Trả lời`, chip mention comment và phiên, composer khi phiên đang mở. Bấm chip mention comment cuộn tới comment đó và chớp sáng. Phiên `closed` chỉ đọc; chọn `Trả lời` trên comment thêm mention comment đó vào composer. Luật chi tiết ở [brief-comments.md](../specs/brief-comments.md).
- Tab `Quyết định`: bộ lọc `Tất cả`, `Quyết định`, `Hành động`, `Lỗi` kèm số đếm; mỗi card hiện chip `type`, chip `origin`, thời gian, tiêu đề, `why`, `rejected`, `evidence`, `refs`. Mỗi ref là một chip xám bấm được; bấm mở modal đọc: ref `path:line` hiện đúng dòng đã chụp lúc ghi (đánh số dòng), ref `path` hiện toàn bộ nội dung file hiện tại ở base dir của run (entry không có run thì cwd server) với nhãn `nội dung hiện tại`, ref khác hiện dòng nói ref không trỏ tới file hay dòng cụ thể. Panel không hiện trạng thái lệch của ref.
- Tab `Thông tin brief`: chỉ hiện `slug`, `status`, tên project, `projectId`, `createdAt`, `updatedAt`, `readyAt`, `id` và nút Sửa brief. `context`, `out`, `open` hiện trong modal thông tin brief, không ở tab này.
- Cột phải gồm khối `Tóm tắt` (trạng thái, project, số tiêu chí `đạt` trên tổng, `updatedAt`) và khối `Lượt chạy` (attempt, nhãn outcome, thời gian bắt đầu, `branch`; bấm mở màn chi tiết run).

### Màn chi tiết run

- Header gộp gồm nút `Quay lại brief`, tên session `slug` cùng nút mũi tên mở modal thông tin brief, và nhãn outcome của run (`đang mở` khi chưa đóng).
- Tab `Tiêu chí`: cùng nội dung item với tab verify của brief, kèm `task` và `why` từ `briefSnapshot`, `branch` và `cwd` ở phần đầu tab. Khi run đóng, tab này chỉ đọc.
- Tab `Quyết định`: journal của riêng run, cùng bộ lọc và card với journal brief.
- Tab `Info`: hiện `run.id`, `attempt`, `outcome`, `branch`, `cwd`, `host`, `startedAt`, `wrappedAt`, `verifyStates`, nhãn `briefSnapshot`, danh sách session gồm `opencodeSessionId`, `attachedAt`, `hostRef`, hoặc dòng `chưa có`.
- Cột phải gồm Wrap bản gọn (tiêu đề `Wrap`, checkbox `Không có quyết định đáng ghi`, nút `Đóng run`, danh sách issue) và khối `Run` (attempt, branch, thời gian bắt đầu, thời gian đóng). Run đã đóng thì Wrap chỉ hiện `wrappedAt`. Lỗi wrap hiện trong danh sách issue.

## Bố cục và style

Bố cục ba pane, token, header gộp, modal thông tin brief, tab mục, markdown, menu cỡ chữ và luật giữ khớp CSS nằm ở [DESIGN.md](../../DESIGN.md). Tài liệu này giữ hành vi: màn nào, tab nào, hiển thị gì và kiểm bằng gì.

## Luật sửa dữ liệu trên panel

1. Mọi thao tác sửa của human trên panel gửi `reason` khác rỗng, trừ việc đặt verify sang `đạt` (chỉ cần evidence): sửa brief, thêm, sửa, xóa mục verify, đổi state sang `chưa-đạt` hoặc `chưa-kiểm`, sửa evidence, reason, và unlock. Panel chặn tại client khi thiếu dữ liệu bắt buộc; server từ chối `reason_required` hoặc `evidence_required` và không đổi dữ liệu, không ghi journal.
2. Mọi thao tác sửa thành công ghi journal `origin=human` với reason trong `decision` hoặc `why` nếu có theo bảng ở Mô hình dữ liệu. Journal không sửa và không xóa.
3. Khóa verify chỉ chặn agent và chỉ đặt cho mục `group=agent`; mục `group=human` không bị khóa. Human sửa trực tiếp state, evidence, reason, `text`, `group` hoặc xóa mục đang khóa được mà không cần unlock; lần sửa thành công tự gỡ `locked_at`. Unlock thủ công vẫn giữ cho mục `group=agent` để human cho agent thử lại; unlock cần reason và ghi `verify_unlocked`.
4. Brief `dropped` hoặc `done` từ chối mọi sửa brief, sửa verify, unlock và drop; brief `done` cũng từ chối tạo run mới.
5. Brief `draft`: sửa giữ `draft`, vẫn ghi journal.
6. Brief `ready` và không có run active: sửa brief hoặc verify đưa brief về `draft` với `ready_at` null.
7. Brief có run active: sửa brief hoặc verify giữ brief `ready`, không đổi `brief_snapshot` của run. `pointerForRun` thấy khác snapshot thì thêm dòng `Brief changed after gate: escalate material changes to the human before continuing.`
8. `POST /api/verify/:id` từ human: chọn được một trong ba trạng thái final `đạt`, `chưa-đạt`, `chưa-kiểm` từ mọi trạng thái, kể cả chọn lại trạng thái hiện tại để cập nhật evidence/reason. `đạt` cần evidence khác rỗng, không bắt buộc reason; `chưa-đạt` cần evidence và reason khác rỗng; `chưa-kiểm` cần reason khác rỗng. Agent giữ luật cũ của mình.
9. Panel hiện nút chuyển nhanh trạng thái trên card verify khi run đang mở; trạng thái đích cần evidence hay reason thì mở popup. Item đã quyết có nút `Sửa` mở panel sửa kết quả inline. Form sửa brief, sửa định nghĩa, thêm và xóa verify hiện theo trạng thái brief và quyền human.
10. Phía agent không đổi: không có MCP tool sửa định nghĩa, thêm, xóa hay unlock verify; agent gọi `verify_update` trên item đang khóa vẫn bị từ chối `verify_locked`. Agent xin human sửa qua lỗi `needs_user` hoặc báo trực tiếp.
11. `POST /api/briefs/:id/done` chỉ actor human gọi được; gọi `markBriefDone`; brief phải ở `ready`, có ít nhất 1 run và mọi run `outcome=wrapped`. Thiếu điều kiện trả `brief_not_ready` hoặc `brief_runs_not_wrapped`. Thành công ghi journal `brief_changed` origin human với `decision="brief marked done"`.

## Hợp đồng API / interface

- `GET /api/projects`: mỗi project có `name`.
- `POST /api/projects`: nhận `{ remote, rootCommit?, name? }`; thiếu `name` thì dùng `defaultProjectName(remote)`.
- `runemark project create --name <name>`: truyền `name`; thiếu `--name` thì không gửi `name`.
- `runemark open`: tạo project mới với `name = basename(cwd)`; project đã có giữ nguyên `name`.
- `POST /api/briefs/:id/edit`: human-only, body gồm các trường cần sửa trong `slug`, `task`, `why`, `context`, `out`, `open` và `reason`; gọi `editBriefByHuman`.
- `POST /api/briefs/:id/verify`: human-only, body `{ code, group, text, reason }`; gọi `addVerifyItem`. Mã trùng trong brief trả `verify_code_duplicate`.
- `POST /api/verify/:id/edit`: human-only, body `{ text?, group?, reason }`; gọi `editVerifyDefinition`. Thiếu cả `text` lẫn `group` bị từ chối; giá trị trùng hiện tại thì trả item hiện tại, không ghi journal.
- `DELETE /api/verify/:id`: human-only, body `{ reason }`; gọi `deleteVerifyItem`.
- `POST /api/verify/:id`: gọi `transitionVerify`; human chọn được `đạt`, `chưa-đạt`, `chưa-kiểm` từ mọi trạng thái và item khóa tự gỡ sau khi lưu. `đạt` cần evidence, không cần reason; `chưa-đạt` cần evidence và reason; `chưa-kiểm` cần reason.
- `POST /api/verify/:id/unlock`: human-only, body `{ reason }`; gọi `unlockVerifyItem`.
- `POST /api/briefs/:id/done`: human-only, body rỗng; gọi `markBriefDone`.
- `runemark brief done <id>`: gọi route done.
- `POST /api/briefs/:id/approve`, `POST /api/briefs/:id/drop`, `POST /api/runs/:id/wrap`, `DELETE /api/briefs/:id`: giữ contract hiện có.
- Panel không thêm route riêng; mọi thao tác đi qua các route trên bằng human token.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
| --- | --- | --- |
| `AC-1` | Migration v5 thêm `projects.name`, backfill đúng tên cho remote local, URL, SCP; `createProject` lưu `name` gửi lên hoặc suy từ remote; hai project trùng tên được chấp nhận | `bun test test/store/migrations.test.ts` và `bun test test/store/projects.test.ts` |
| `AC-2` | `POST /api/projects` nhận `name`, `GET /api/projects` trả `name`; `runemark project create --name` ghi tên đó; `runemark open` tạo project mới với `name=basename(cwd)` và project đã có giữ nguyên `name` | `bun test test/server/api.test.ts` và bước thủ công: tạo project bằng `runemark project create --remote github.com/demo/app --name "Demo app"`, rồi chạy `runemark open` trong `/tmp/opencode/runemark-demo`, xem `GET /api/projects` |
| `AC-3` | Panel hiện tên project ở card hàng đợi và tab `Thông tin brief`; project không có trong map hiện `projectId` | Bước thủ công: tạo hai project name `alpha`, `beta` cùng hai brief, mở `http://127.0.0.1:7878/`, hàng đợi hiện `alpha` và `beta`, mở brief thấy đúng tên project |
| `AC-4` | Màn brief có đủ tab `Tiêu chí`, `Lượt chạy`, `Quyết định`, `Thông tin brief` với thông tin đã liệt kê; màn run có đủ tab `Tiêu chí`, `Quyết định`, `Info` cùng cột phụ wrap | Bước thủ công: mở một brief và một run trên panel, đối chiếu từng mục với mục `Các màn và tab` |
| `AC-5` | Mọi route sửa của human thiếu dữ liệu bắt buộc trả `reason_required` hoặc `evidence_required`, không đổi dữ liệu và không ghi journal, trừ `đạt` chỉ cần evidence; agent token trên route human-only trả `human_only` | `bun test test/state/panel-edit.test.ts` và `bun test test/server/api.test.ts` |
| `AC-6` | Khóa chỉ chặn agent: agent `verify_update` item khóa bị từ chối `verify_locked`; human sửa state/evidence/reason, định nghĩa hoặc xóa item khóa trực tiếp thành công và lock tự gỡ; unlock thủ công vẫn xóa `locked_at` và ghi `verify_unlocked` | `bun test test/state/panel-edit.test.ts` |
| `AC-7` | Human đặt `đạt` chỉ cần evidence khác rỗng, không bắt buộc reason; `chưa-kiểm` và `chưa-đạt` vẫn cần reason khác rỗng; agent vẫn bị luật cũ giới hạn | `bun test test/state/panel-edit.test.ts` |
| `AC-8` | Human sửa `text`/`group` qua route edit thành công, `code` không đổi; `text` rỗng bị từ chối; đổi `chờ-human` sang `agent` bị từ chối `invalid_group_state`; journal là `brief_changed` với `action=verify_edited` | `bun test test/state/panel-edit.test.ts` |
| `AC-9` | Human thêm verify item có reason thành công và ghi `brief_changed` với `action=verify_added`; mã trùng bị từ chối `verify_code_duplicate` | `bun test test/state/panel-edit.test.ts` |
| `AC-10` | Human xóa verify item có reason thành công và ghi `brief_changed` với `action=verify_deleted`; xóa item khóa cũng thành công | `bun test test/state/panel-edit.test.ts` |
| `AC-11` | Human sửa brief có reason thành công và ghi `brief_changed`; draft giữ draft; ready không active về draft; active giữ ready, snapshot không đổi và `pointerForRun` có dòng `Brief changed after gate` | `bun test test/state/panel-edit.test.ts` và `bun test test/pointer.test.ts` |
| `AC-12` | Panel hiện badge khóa, nút Unlock có reason, các nút chuyển nhanh `Đạt` / `Chưa đạt` / `Chưa kiểm` mở popup nhập evidence/reason, nút `Sửa` mở panel sửa kết quả inline, form sửa brief, form sửa `text`, `group`, form thêm và nút xóa verify; lưu thành công tải lại dữ liệu mới; run đã đóng chỉ đọc ở tab `Tiêu chí` | Bước thủ công: mở brief có mục group `agent` đang khóa, bấm `Chưa đạt` hoặc `Đạt`, nhập evidence/reason trong popup và bấm Lưu kết quả; bấm `Sửa`, đổi evidence rồi Lưu kết quả; sau đó sửa `text` thành `moi`, thêm mục `V9`, xóa `V9`, sửa brief context; mỗi lần lưu thấy giá trị mới và journal có entry tương ứng |
| `AC-13` | Nút `Done` chỉ hiện khi brief `ready`, có ít nhất 1 run và mọi run `outcome=wrapped`; bấm Done chuyển brief sang `done`, ghi journal `brief_changed`; brief `done` ẩn nút sửa, duyệt, bỏ và không tạo run mới | `bun test test/state/brief-done.test.ts`, `bun test test/server/api.test.ts` và bước thủ công: mở brief đủ điều kiện, bấm Done, thấy chip `done`; brief có run `abandoned` không hiện nút Done |
| `AC-14` | Human đặt được trạng thái verify `Đạt`, `Chưa đạt`, `Chưa kiểm` từ nút chuyển nhanh trên card mà không cần unlock trước; popup chỉ hiện ô bắt buộc của trạng thái đích; chọn lại trạng thái hiện tại cập nhật được evidence/reason | `bun test test/state/panel-edit.test.ts` và bước thủ công: mở run có item `chưa-kiểm` đang khóa, bấm `Đạt`, popup chỉ có ô evidence, nhập evidence, bấm Lưu kết quả, item chuyển `đạt` và mất badge khóa; bấm `Chưa đạt` popup có cả evidence và reason |
| `AC-15` | Nút mũi tên cạnh tên session mở modal thông tin brief; ba tab Context, Out, Open render Markdown bằng `marked v12.0.2` rồi lọc bằng `DOMPurify 3.1.6`; `script`, `iframe`, `style`, `form`, `object`, `embed`, `link`, `meta` và thuộc tính `style` bị chặn; liên kết có `target="_blank"` và `rel="noopener noreferrer"`; ảnh có `loading="lazy"`; Escape đóng modal | Bước thủ công: tạo brief có `context` chứa `## Bối cảnh`, `**đậm**`, `<script>window.rm=1</script>` và `[liên kết](https://example.com)`, mở brief, bấm nút mũi tên, tab Context thấy heading và chữ đậm đã render, `window.rm` không được đặt, liên kết có `target="_blank"`, Escape đóng modal |
| `AC-16` | Menu cỡ chữ trên topbar có bốn mức Nhỏ, Vừa, Lớn, Rất lớn ứng với `--font-scale` 1.08, 1.2, 1.32, 1.44; mặc định Vừa 1.2; mức đã chọn lưu ở `localStorage` key `rm-font-size-v2` và giữ sau khi tải lại trang | Bước thủ công: mở menu `T`, chọn Lớn, tải lại trang, chữ nền lớn hơn và `localStorage.getItem("rm-font-size-v2")` trả mức đã chọn |
| `AC-17` | Tab `Thông tin brief` chỉ hiện `slug`, `status`, tên project, `projectId`, `createdAt`, `updatedAt`, `readyAt`, `id` và nút Sửa brief; `context`, `out`, `open` chỉ hiện trong modal thông tin brief | Bước thủ công: mở brief, tab `Thông tin brief` không thấy `context`, `out`, `open`; mở modal thấy đủ ba tab |
| `AC-18` | Panel dựng theo bố cục Khung: ba pane cuộn riêng, header gộp, tab dọc, modal trượt từ trên xuống, nút icon có `title` và `aria-label`; mọi custom property và mọi cặp `property: value` trong CSS panel có trong `test/fixtures/panel-style-khung.json` | `bun test test/server/panel-style.test.ts` và bước thủ công: đối chiếu panel với mock Khung ở 1440x900 và 390x844 |
| `AC-19` | Màn hàng đợi không hiện rail trái danh sách brief; nội dung và cột `Tổng quan` rộng chiếm phần còn lại của viewport; màn brief và run vẫn có rail trái | Bước thủ công: mở `http://127.0.0.1:7879/`, không thấy cột danh sách brief bên trái, card giữa trang bắt đầu từ mép trái; mở một brief thấy rail trái trở lại |
| `AC-20` | Icon trong nút icon của topbar nằm giữa nút theo cả hai chiều | Bước thủ công: mở panel, tâm icon của nút `T` và nút token trùng tâm nút |
| `AC-21` | Kéo tay kéo mép phải rail hàng đợi hoặc mép trái cột phụ để đổi bề rộng; bề rộng lưu ở `localStorage` key `rm-rail-w` và `rm-side-w` và giữ sau khi tải lại; rail kẹp 160 đến 460px, cột phụ kẹp 200 đến 560px, nội dung giữ tối thiểu 320px; dưới 1020px ẩn tay kéo | Bước thủ công: mở một brief, kéo mép phải rail sang phải 60px, tải lại trang, rail vẫn rộng 296px và `localStorage.getItem("rm-rail-w")` là `296`; kéo mép trái cột Tóm tắt sang trái 40px, tải lại, cột vẫn giữ; màn 390x844 không có tay kéo |
| `AC-22` | Modal thông tin brief là con của cột giữa, nằm trọn trong cột giữa cách mỗi bên 8px, không đè rail hay cột phụ kể cả khi kéo cột; lúc mở modal không nhảy vị trí, trượt từ trên xuống bằng `modal-drop-in`; dưới 1020px modal rộng sát mép 4px | Bước thủ công: mở brief, mở modal, đo vị trí modal ngay khi vừa mở và sau khi animation xong (trùng nhau), kéo rail rộng hết mức, modal không chạm rail và không chạm cột phụ; đặt 390x844, modal rộng sát mép 4px |
| `AC-23` | Mở modal thì scrim chỉ phủ cột giữa; rail hàng đợi và cột phụ không bị phủ; dưới 1020px scrim phủ toàn màn hình dưới header | Bước thủ công: mở modal ở 1440x900, rail và cột Tóm tắt không tối đi, chỉ vùng nội dung tối và mờ; thu về 390x844, scrim phủ cả màn hình dưới header |
| `AC-24` | Nội dung dài trên panel render Markdown qua `marked` rồi lọc `DOMPurify`: `text`, `reason`, `evidence` của verify card và `title`, `why`, `rejected`, `evidence` của journal card. Nội dung dài hơn 240 ký tự bị gập 4 dòng kèm nút `Xem thêm...`; bấm nút mở modal đọc nội dung đầy đủ, đóng bằng nút Đóng, bấm scrim hoặc Escape | Bước thủ công: tạo verify item có evidence chứa heading, list và code block dài hơn 240 ký tự, chốt `Đạt`; card gập 4 dòng, bấm `Xem thêm...` thấy modal render đủ heading, list, code block, Escape đóng modal; journal decision dài cũng có `Xem thêm...` |
| `AC-25` | Bảng `Info` của run dành cột `Trường` rộng 148px, cột `Giá trị` chiếm phần còn lại | Bước thủ công: mở màn run, tab `Info`, cột `Trường` hẹp và `briefSnapshot` hiển thị dài theo cột `Giá trị` |
| `AC-26` | Wrap card ở cột phải có nút `Đóng run` rộng bằng card, cao 36px, có icon và nhãn chữ `Đóng run`; không dùng nút icon vuông | Bước thủ công: mở một run đang mở, cột phải thấy nút trắng `✓ Đóng run` rộng hết card trong Wrap |
| `AC-27` | Nút trong hành động verify và trong form hiện nhãn chữ: `Đạt`, `Chưa đạt`, `Chưa kiểm`, `Sửa`, `Sửa định nghĩa`, `Xóa`, `Mở khóa`, `Lưu kết quả`, `Hủy`; nút không còn vuông icon-only trừ nút chat bàn luận có badge và nút đóng ở head modal | Bước thủ công: mở một brief có run đang mở, đọc được nhãn chữ trên mọi nút hành động của card verify và nút `Lưu kết quả`, `Hủy` trong popup và panel sửa |
| `AC-28` | Trên mobile ở màn run, Wrap card và khối `Run` nằm cùng một hàng hai cột, kể cả dưới 620px; không tràn ngang | Bước thủ công: mở một run ở 390x844, cột phụ có Wrap bên trái và Run bên phải, cùng hàng, không cuộn ngang |
| `AC-29` | Mỗi ref trong journal card là chip xám bấm được; bấm `path:line` mở modal đọc với đoạn đã chụp lúc ghi (đánh số dòng), bấm `path` mở modal với toàn bộ nội dung file hiện tại (nhãn `nội dung hiện tại`), bấm ref khác mở modal với dòng giải thích; không có chip trạng thái hay dòng hint trạng thái | Bước thủ công: mở journal của brief `refs-capture-demo`, bấm `notes.txt:5` thấy đúng dòng 5 không có chữ `(moi)` dù file đã sửa; bấm `notes.txt` thấy cả file có `(moi)`; bấm `D28` thấy dòng `Ref này không trỏ tới file hay dòng cụ thể.` |
| `AC-30` | Lúc ghi journal, ref `path:line` chụp đúng dòng được nhắc (tối đa 1024 ký tự) và `path` không lưu nội dung; `GET /api/journal/:id/ref?ref=...` human token trả `kind: line` với dòng đã chụp, `kind: file` với nội dung file hiện tại ở base dir của run, `kind: none` cho ref khác hoặc URL; URL không bị chụp anchor | `bun test test/store/anchors.test.ts` và bước thủ công: gọi route trên với 3 loại ref |
| `AC-31` | Không còn đường kẻ ngang trang trí trong nội dung: trên hàng action của verify card, dưới header modal đọc, dưới header modal thông tin brief, dưới tiêu đề section trong modal, dưới `h1` trong markdown, giữa các issue trong Wrap; vẫn giữ đường dưới topbar, dưới header gộp, đường kẻ dòng của bảng Info, bảng Thông tin brief và bảng trong markdown | Bước thủ công: mở một brief có run, card verify không có vạch trên hàng nút action; mở modal thông tin brief và modal đọc ref, không có vạch dưới header; mở tab Info của run và tab Thông tin brief, hai bảng vẫn có đường kẻ dòng |
| `AC-32` | Mục `group=human` ở `chưa-làm` hoặc `chờ-human` hiện badge `cần bạn chốt` kể cả khi còn `locked_at` từ dữ liệu cũ; mục `human` không hiện nút `Mở khóa`; lưu verdict xong item thành final và `locked_at` null | Bước thủ công: mở run có mục `V4` nhóm human state `chờ-human` và `locked_at` khác null, thấy badge `cần bạn chốt` và không thấy nút `Mở khóa`, chọn `Đạt`, nhập evidence, bấm `Lưu kết quả`, item chuyển `đạt` và mất khóa; `bun test test/state/wrap-contract.test.ts` kiểm mục human không bị đặt khóa |

## Câu hỏi mở

- Có cần thêm đổi tên project và nút abandon run trên panel không? Nếu có thì thêm `UC` và `AC` mới vào tài liệu này.
