---
serve-purpose: Định nghĩa luật chuyển trạng thái, quyền và wrap để implement và test bám theo
status: implemented
decided-by: LeviathanST
decided-on: 2026-12-14
updated-on: 2026-12-28
related-docs:
  - RECIPE.md
  - docs/decisions.md
  - docs/architecture.md
  - docs/specs/store-schema.md
  - docs/features/panel.md
---

# Feature: State machine

## Mục tiêu

State machine là nơi duy nhất quyết định trạng thái nào hợp lệ. Agent và panel đều gọi server; việc server từ chối thì không xảy ra. Spec này chốt luật đó trước khi có HTTP route, MCP tool hay panel.

## Phạm vi

- Trong: chuyển trạng thái brief, run, verify; phân quyền theo vai; snapshot lúc tạo run; kiểm tra wrap và hình dạng lỗi trả về; resolve project và prompt gộp alias; sự kiện hệ thống phát sinh.
- Ngoài: HTTP route, MCP tool name và input schema chi tiết, plugin trong pane, panel. Các tầng đó thuộc bước sau trong D36, dùng đúng luật ở đây.
- Ngoài: export, backup, multi-machine transport. Spec này chỉ chốt quyền của token, không chốt cách token đi qua mạng.

## Mô hình dữ liệu

Không thêm bảng mới so với spec store. Spec này dùng thêm các sự kiện hệ thống `brief_changed` và `alias_suggestion` trong cùng bảng journal; event của brief gắn `brief_id`, event alias gắn `project_id` và để `brief_id` null. `verify_unlocked` thuộc [wrap-contract-hardening.md](wrap-contract-hardening.md). `brief_snapshot` chụp từ bản brief ready tại lúc tạo run.

## Luồng chính

### UC-1: Mở run từ brief ready

1. Human duyệt gate trên panel: brief `draft` chuyển `ready`.
2. Tạo run: server từ chối nếu brief chưa ready hoặc đã có run chưa wrap của cùng brief.
3. Server ghi `attempt` là số lượt tiếp theo, chụp `brief_snapshot`, ghi sự kiện `run_started`.
4. Session đầu tiên gắn vào qua `run_sessions`. Mở session mới trong lúc run chưa wrap thì gắn tiếp vào run cũ.

### UC-2: Sửa brief

1. Brief đang `draft`: sửa tự do.
2. Brief đang `ready` và chưa có run active: sửa thì quay về `draft`, phải duyệt lại.
3. Brief đang có run active: sửa bắt buộc kèm `reason`, server ghi sự kiện `brief_changed`. Snapshot của run không đổi.
4. Sửa brief hoặc verify qua panel dùng [features/panel.md](../features/panel.md): thao tác human ghi journal; sửa brief, sửa định nghĩa, xóa, `chưa-đạt` và `chưa-kiểm` cần reason, riêng `đạt` chỉ cần evidence.

### UC-3: Verify và wrap

1. Agent cập nhật mục nhóm agent bằng bằng chứng chạy thật.
2. Mục nhóm human: agent chỉ trình, chuyển `chờ-human` hoặc `chưa-đạt` kèm bằng chứng và reason.
3. Human chốt mục human thành một trong ba trạng thái final `đạt`, `chưa-đạt`, `chưa-kiểm` kèm xác nhận; human cũng sửa được item đang khóa trực tiếp, lần sửa thành công tự gỡ khóa.
4. `wrap_request` kiểm tra mọi mục và trả lỗi có cấu trúc nếu thiếu. Lỗi thuộc loại cần nội dung thì agent thông báo cho user hội ý, không tự điền.
5. Đủ điều kiện thì run đóng: ghi `verify_states`, `wrapped_at`, `outcome=wrapped`, sự kiện `run_wrapped`.

### UC-4: Resolve project và gộp alias

1. Client gửi `remote_url` và `root_commit` lấy từ git local.
2. Khớp `canonical_remote` hoặc alias: dùng project đó.
3. Remote lạ nhưng `root_commit` trùng project đã có: server ghi gợi ý, panel hiện prompt gộp. Chưa gộp thì chưa tạo brief cho lần gọi này.
4. Human xác nhận gộp: remote mới thành canonical, remote cũ thành alias. Human từ chối: tạo project mới tách riêng.

### UC-5: Đánh dấu brief done

1. Human gọi `markBriefDone(briefId, actor)` trên brief `ready`.
2. Server từ chối nếu brief không ở `ready` (`brief_not_ready`), chưa có run nào hoặc có run `outcome` khác `wrapped` (`brief_runs_not_wrapped`).
3. Hợp lệ thì brief chuyển `done`, ghi journal `brief_changed` origin human với `decision="brief marked done"`.
4. Brief `done` từ chối mọi sửa brief, sửa verify, unlock, drop và tạo run mới.

## Hợp đồng API / interface

Các phép toán nội bộ mà tầng transport bước sau phải gọi, không tự kiểm tra lại:

| Phép toán | Điều kiện |
|---|---|
| `approveBrief(briefId, actor)`, `dropBrief(briefId, actor)` | Chỉ actor human |
| `markBriefDone(briefId, actor)` | Chỉ actor human; theo UC-5 |
| `updateBrief(briefId, patch, actor, reason?)` | Theo luật UC-2; brief `done` bị từ chối |
| `editBriefByHuman(briefId, patch, reason, actor)` | Human, luôn cần reason, ghi `brief_changed`; theo [features/panel.md](../features/panel.md) |
| `addVerifyItem(briefId, input, reason, actor)`, `editVerifyDefinition(itemId, patch, reason, actor)`, `deleteVerifyItem(itemId, reason, actor)` | Human, luôn cần reason, ghi `brief_changed` và `verify_code_duplicate` khi trùng code; theo [features/panel.md](../features/panel.md) |
| `startRun(briefId, actor, meta?)` | Brief phải ready, chưa có run chưa wrap |
| `attachSessionToRun(runId, sessionId, hostRef)` | Run chưa đóng |
| `addAgentJournal(...)` | Type agent bắt buộc decision, why, refs; type `decision` bắt buộc rejected |
| `transitionVerify(itemId, to, payload, actor)` | Theo bảng chuyển trạng thái và ma trận quyền; actor human chọn được ba trạng thái final và tự gỡ khóa; `đạt` cần evidence, `chưa-đạt` cần evidence và reason, `chưa-kiểm` cần reason |
| `wrapRun(runId, actor, options?)` | Theo luật wrap bên dưới, hoặc trả lỗi có cấu trúc |
| `unlockVerifyItem(itemId, reason, actor)` | Chỉ actor human, reason khác rỗng, item đang khóa |
| `abandonRun(runId, reason, actor)` | Chỉ actor human |
| `resolveProject(gitInfo, actor)` | Theo UC-4, có thể trả gợi ý gộp thay vì project |

Quyền có hai vai: `human` từ panel, `agent` từ token máy. Mọi phép toán đổi trạng thái đều nhận actor và bị kiểm tra ở tầng này, transport không tự quyết. Brief `dropped` hoặc `done` bị từ chối ở mọi phép toán sửa brief, sửa verify, unlock và drop.

`refs` của journal entry dùng hai dạng đường dẫn có ý nghĩa riêng: `path:line` hoặc `path:line:col` để server chụp đúng dòng đó làm bằng chứng bất biến, `path` để chỉ cả file và đọc sống khi xem; ref khác (symbol, mã quyết định) là nhãn. URL không tính là path.

### Bảng chuyển verify

Nhóm agent:

- `chưa-làm` sang `đạt`, `chưa-đạt`, `chưa-kiểm`.
- `chưa-đạt` sang `đạt`, `chưa-kiểm`.
- `đạt` sang `chưa-đạt` khi chạy lại bằng chứng và rớt, bắt buộc output lỗi và reason.
- `chưa-kiểm` sang `chưa-làm` khi mở lại.

Nhóm human:

- Agent chỉ được đặt `chờ-human` và `chưa-đạt` kèm bằng chứng và reason.
- Human đặt được `đạt`, `chưa-đạt` hoặc `chưa-kiểm` từ mọi trạng thái, kể cả chọn lại trạng thái hiện tại để cập nhật evidence/reason.
- Human đóng mục bằng `chưa-đạt` kèm reason tại wrap review cũng hợp lệ.
- Human đặt `đạt` cần evidence khác rỗng, không bắt buộc reason; `chưa-đạt` cần evidence và reason; `chưa-kiểm` cần reason.
- Khóa verify chỉ chặn agent và chỉ đặt cho mục nhóm agent; mục nhóm human không bao giờ bị khóa. Human sửa item đang khóa trực tiếp được và lần sửa thành công xóa `locked_at`. Agent gọi `verify_update` trên item khóa vẫn nhận `verify_locked`.

### Luật wrap

Wrap hợp lệ khi đồng thời:

- Mọi mục verify ở trạng thái cuối `đạt` kèm evidence khác rỗng, `chưa-đạt` kèm reason, hoặc `chưa-kiểm` kèm reason.
- Mọi mục human đã do human chốt một trong ba trạng thái cuối trên.
- Run có ít nhất một journal entry của agent, hoặc human đã xác nhận không có quyết định đáng ghi. Trường hợp thứ hai ghi sự kiện hệ thống `wrap_declared_empty`.

Lỗi wrap trả về danh sách có cấu trúc, mỗi lỗi gồm `code`, `item_id` nếu có, `kind`, `message`:

- `kind=self_fixable`: thiếu bằng chứng từ lệnh chạy, gồm `verify_evidence_missing`; agent tự chạy bổ sung rồi gọi lại; issue này không khóa item.
- `kind=needs_user`: thiếu nội dung, thiếu reason có ý nghĩa, hoặc mục human chưa chốt; issue có `item_id` khóa item nhóm agent với agent cho tới khi human unlock hoặc human sửa item trực tiếp. Item nhóm human không bị khóa. Human vẫn xem và sửa được item đang khóa. Xem chi tiết ở [wrap-contract-hardening.md](wrap-contract-hardening.md).

Sự kiện hệ thống server tự ghi, theo nhóm:

- Vòng đời run: `run_started`, `session_attached`, `session_resumed`, `run_wrapped`, `run_abandoned`.
- Gate và verify: `gate_approved`, `brief_changed`, `verify_changed`, `verify_unlocked`, `wrap_rejected`, `wrap_declared_empty`.
- Project: `alias_suggestion`, `alias_confirmed`.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
|---|---|---|
| `AC-1` | Tạo run cho brief draft bị từ chối | `bun test test/state/run-create.test.ts` |
| `AC-2` | Brief thứ hai của cùng brief khi đã có run chưa wrap bị từ chối | `bun test test/state/run-create.test.ts` |
| `AC-3` | Snapshot của run giữ nguyên nội dung lúc tạo run dù brief bị sửa trong lúc chạy | `bun test test/state/snapshot.test.ts` |
| `AC-4` | Sửa brief ready khi chưa có run làm brief quay về draft | `bun test test/state/brief-edit.test.ts` |
| `AC-5` | Sửa brief khi có run active mà thiếu reason bị từ chối; đủ reason thì ghi `brief_changed` | `bun test test/state/brief-edit.test.ts` |
| `AC-6` | Token agent đặt `đạt` cho mục human bị server từ chối | `bun test test/state/verify-authz.test.ts` |
| `AC-7` | Mục human chuyển `chờ-human` rồi human chốt `đạt` thành công và lưu xác nhận | `bun test test/state/verify-authz.test.ts` |
| `AC-8` | Mục `chưa-đạt` thiếu reason bị từ chối ở mọi nhóm | `bun test test/state/verify-transitions.test.ts` |
| `AC-9` | Wrap khi còn mục `chưa-làm` bị từ chối, lỗi có `code`, `item_id`, `kind=needs_user` | `bun test test/state/wrap.test.ts` |
| `AC-10` | Wrap khi run chưa có journal entry của agent bị từ chối, trừ khi human xác nhận `wrap_declared_empty` | `bun test test/state/wrap.test.ts` |
| `AC-11` | Wrap đủ điều kiện đóng run, chụp `verify_states`, ghi `run_wrapped` | `bun test test/state/wrap.test.ts` |
| `AC-12` | Remote lạ trùng root commit trả gợi ý gộp alias, chưa tạo project mới cho tới khi human xác nhận | `bun test test/state/alias.test.ts` |
| `AC-13` | Purge brief do agent token gọi bị từ chối | `bun test test/state/purge-authz.test.ts` |
| `AC-14` | Gợi ý gộp alias ghi `alias_suggestion` với `project_id` và `brief_id` null; xác nhận gộp ghi `alias_confirmed` cùng dạng | `bun test test/state/alias.test.ts` |
| `AC-15` | Brief chỉ chuyển `done` từ `ready` khi có ít nhất 1 run và mọi run `outcome=wrapped`; run `abandoned` chặn điều kiện; brief `done` từ chối sửa, drop và tạo run mới | `bun test test/state/brief-done.test.ts` và `bun test test/server/api.test.ts` |
| `AC-16` | Human đặt được một trong ba trạng thái final từ mọi trạng thái, kể cả chọn lại trạng thái hiện tại; human sửa item khóa trực tiếp và lock tự gỡ; agent vẫn bị `verify_locked` | `bun test test/state/panel-edit.test.ts` và `bun test test/server/api.test.ts` |

## Câu hỏi mở

- Giới hạn số vòng wrap bị từ chối chưa có trong code; cần chốt luật và bổ sung nếu muốn áp dụng.
- Câu chữ lỗi wrap: cần viết lại sau khi chạy eval ở bước 3, tránh câu mơ hồ khiến agent bịa.
- `stalled` là nhãn hiển thị suy ra từ run chưa đóng quá lâu; chưa có ngưỡng trong code.
