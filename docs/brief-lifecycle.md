---
serve-purpose: Vòng đời brief từ seed tới done và những gì được inject vào session ở từng giai đoạn
status: implemented
updated-on: 2026-12-31
related-docs:
  - RECIPE.md
  - docs/architecture.md
  - docs/skills.md
  - docs/decisions.md
  - docs/specs/state-machine.md
  - docs/specs/open-selection.md
  - docs/specs/host-adapter-contract.md
  - docs/specs/wrap-contract-hardening.md
  - docs/features/panel.md
---

# Brief lifecycle và injected context

Tài liệu này mô tả hành vi hiện có của runemark: brief đi qua những giai đoạn nào, ai làm gì ở từng giai đoạn, và lúc đó agent nhận được gì qua prompt, instructions, Runemark context block, hard rules, protocol, skill hay MCP. Host adapter hiện có trong repo là plugin OpenCode; hợp đồng chung cho OpenCode và DSH nằm ở [specs/host-adapter-contract.md](specs/host-adapter-contract.md).

Có ba trục trạng thái cần phân biệt:

- **Brief status** trong store: `draft`, `ready`, `dropped`, `done`.
- **Brief review state** chỉ áp dụng cho `draft`, suy từ `submitted_at` và `updated_at`: `new`, `submitted`, `changed`.
- **Run** của brief: mỗi lần mở là một `attempt`, có `outcome` `wrapped`, `abandoned` hoặc chưa đóng. Trạng thái run và verify còn quyết định **phase** mà pointer trả về: `briefing`, `executing`, `waiting-human`, `wrapping`, `done`.

## Các trục trạng thái

### Brief status và review state

| Status | Ý nghĩa | Chuyển tiếp chính |
|---|---|---|
| `draft` | Brief mới từ seed hoặc đang soạn; chưa duyệt gate | Human duyệt: `approveBrief` chuyển sang `ready`; human bỏ: `dropBrief` chuyển sang `dropped` |
| `ready` | Brief đã duyệt; có thể mở run | Mở run bằng `runemark open` hoặc human CLI; `markBriefDone` chuyển sang `done` khi có ít nhất một run và mọi run `outcome=wrapped`; human bỏ được sang `dropped` |
| `dropped` | Brief bị bỏ; terminal | Không sửa, không mở run |
| `done` | Brief hoàn tất; read-only | Không sửa, không mở run, không drop |

Review state của brief `draft`:

| Review state | Điều kiện | Ý nghĩa |
|---|---|---|
| `new` | `submitted_at` null | Brief chưa từng được agent submit; human chưa có gì để duyệt |
| `submitted` | `submitted_at` khác null và `updated_at <= submitted_at` | Agent đã submit, nội dung chưa đổi; chờ human duyệt |
| `changed` | `submitted_at` khác null và `updated_at > submitted_at` | Brief đã đổi sau lần submit gần nhất; cần human xem lại trước khi tiếp tục |

Agent không tự chuyển brief sang `ready` hay `done`. `brief_submit` chỉ nhận actor agent, chỉ chạy trên brief `draft`, đặt `submitted_at` bằng thời điểm hiện tại và nhắc human duyệt; nó không đổi `status`. `approveBrief` đặt thêm `submitted_at` nếu brief chưa có. Brief `ready` không có run active mà bị sửa sẽ quay về `draft`, giữ `submitted_at` cũ nên review state thành `changed`.

### Run

- Tạo run chỉ bằng actor human: `runemark open`, `runemark run start`, hoặc panel gọi route run. `startRun` từ chối brief chưa `ready` và từ chối nếu brief đã có run chưa wrap.
- Lúc tạo run, server chụp `brief_snapshot` gồm các field của brief và định nghĩa verify item (code, group, text), ghi `attempt` mới và journal `run_started`.
- Một brief có thể có nhiều attempt; mỗi attempt chỉ mở khi attempt trước đã đóng (`wrapped` hoặc `abandoned`).
- Run đóng khi `wrapRun` thành công (`outcome=wrapped`) hoặc `abandonRun` (`outcome=abandoned`, chỉ human). `stalled` là nhãn hiển thị suy ra từ run chưa đóng quá lâu, chưa có ngưỡng trong code.
- Phase của run do pointer tính từ trạng thái verify item:
  - `executing`: còn mục verify chưa final và còn việc cho agent hoặc còn mục human ở `chưa-làm`.
  - `waiting-human`: không còn việc agent, không còn mục human `chưa-làm`, và có ít nhất một mục `chờ-human`.
  - `wrapping`: mọi mục verify đã ở trạng thái final theo `isFinal`.
  - `done`: run đã có `wrappedAt` hoặc `outcome`.

### Session claim và lease

- Trước khi spawn host, `runemark open` reserve một row `agent_sessions` với `session_key` sinh ngẫu nhiên, `host_ref`, `project_id` và `brief_id` nếu đã chọn brief. Nếu brief đã có session host cũ trong `run_sessions` hoặc `agent_sessions`, server chọn session gần nhất, reuse row `agent_sessions` tương ứng hoặc tạo row với `session_id` cũ, và trả `resume` để lệnh mở lại session trên host cũ thay vì tạo session mới.
- Plugin gọi `runemark session attach --key <sessionKey> --session <host session id>` bằng session capability tokenless để gắn `session_id` vào row; gọi lặp idempotent. Với active run, plugin gọi `runemark attach --run <runId> --session <sessionId> --key <sessionKey>`.
- Mỗi lần lấy context, server cập nhật `last_seen_at` của session. Session còn live nếu `last_seen_at` nằm trong lease TTL, mặc định 300 giây, chỉnh bằng `RUNEMARK_SESSION_LEASE_SECONDS`.
- Brief có session live khác bị coi là busy; `runemark open` từ chối trừ khi có `--takeover`. Khi host process con thoát, `runemark open` gọi `POST /api/sessions/release` để nhả claim ngay; nếu tiến trình bị kill đột ngột, lease hết hạn là lưới đỡ.
- Với session seed chưa có `brief_id`, lần lấy context kế tiếp sau `brief_create` sẽ claim draft mới nhất được tạo sau `attached_at` của session và chưa bị session live khác giữ.

## Các lớp được inject

Trước khi đi vào từng giai đoạn, đây là các lớp agent có thể nhận:

1. **Global `AGENTS.md` trigger.** `runemark setup` thêm vào `~/.config/opencode/AGENTS.md` dòng: khi user nhắc runemark hoặc session có Runemark context block, load skill `work` trước khi hành động; đọc trạng thái brief/run qua MCP, không tự suy từ chat; không có brief/run thì hỏi. Dòng này nằm ở instruction layer của OpenCode và có ở mọi session.
2. **Prompt đầu của `runemark open`.** Nếu brief đã có session host cũ, lệnh spawn `opencode --session <sessionId>` trên host cũ, không truyền `--prompt`; agent nhận context qua plugin ở model call kế tiếp. Nếu chưa có session cũ, lệnh tạo session OpenCode mới qua `opencode api post /api/session`, rồi spawn `opencode --session <sessionId> --prompt <prompt>` với prompt seed, draft briefing, hoặc `Continue the active run.`. Trước khi spawn, lệnh ghi binding file keyed theo session id; plugin chạy trong OpenCode server dùng chung đọc file này thay vì dựa vào env của process server. File bị xóa khi host thoát.
3. **Env của tiến trình host.** `runemark open` đặt `RUNEMARK_URL`, `RUNEMARK_CLI`, `RUNEMARK_SKILL_DIR`, `RUNEMARK_PROJECT_ID`, `RUNEMARK_HOST`, `RUNEMARK_SESSION_KEY`, `RUNEMARK_PHASE` (`briefing` hoặc `run`). `RUNEMARK_BRIEF_ID` có khi đã chọn brief; `RUNEMARK_RUN_ID` chỉ có khi session gắn với active run. Không có token human hay token MCP trong env host/shell; tiến trình `runemark mcp` tự đọc MCP adapter token (`agent.token`) ngoài env host.
4. **Host adapter injection.** Plugin OpenCode chạy khi session có `RUNEMARK_SESSION_KEY` hoặc `RUNEMARK_RUN_ID`. Ở prompt đầu, plugin gọi `runemark session attach` và, với active run, gọi `runemark attach --run <runId> --session <sessionID> --key <sessionKey>` bằng session capability tokenless để ghi `run_sessions` và journal attach/resume. Trước mỗi model call, plugin gọi `runemark context --key <sessionKey> --session <host session id> [--run <runId>]`; lệnh dựng ba phần từ server: hard rules trích từ `SKILL.md`, protocol theo phase (`briefing`, `executing`, `wrapping`, thêm `resuming` khi cần), và Runemark context block từ pointer. Toàn bộ nằm ở instruction layer, không bị compaction cắt. Nếu attach hoặc context lỗi, plugin inject cảnh báo rõ và bảo agent không dùng tool runemark cho tới khi human xử lý.
5. **Skill `work`.** Skill catalog có mô tả `work`; body đầy đủ của `SKILL.md` không tự nạp, nhưng mục `## Hard rules` và protocol theo phase được adapter đọc từ chính các file trong `skills/work` và inject như trên. Agent vẫn dùng skill tool để đọc reference hoặc protocol chi tiết khi cần.
6. **MCP tool.** 11 tool được khai báo qua MCP server `runemark` trong `opencode.jsonc`; tool schema nằm trong request mỗi lượt, còn brief và journal chỉ được đọc khi agent gọi tool. OpenCode gửi session id trong `_meta["ai.opencode/sessionID"]`; server chỉ chạy tool khi session đang có binding live và brief/run đầu vào đúng scope, nếu không trả `binding_missing` hoặc `binding_mismatch` với `kind=needs_user`.
7. **Panel và state machine.** Panel human không nằm trong context của agent. Thay đổi từ panel chỉ phản ánh vào lần lấy context hoặc MCP tool kế tiếp. Server state machine là nơi giữ luật, không phải plugin.

## Tóm tắt injection theo giai đoạn

| Giai đoạn | Prompt đầu | Session claim | Hard rules và protocol | Runemark context block | MCP tool |
|---|---|---|---|---|---|
| `runemark open <seed>` | Prompt seed, project id | Có `session_key`, chưa có `brief_id` | `SKILL.md` hard rules, `protocols/briefing.md` | Project pointer: chưa có brief, đọc repo/seed rồi `brief_create`; sau `brief_create` claim draft và thấy review state | 11 tool; agent tạo draft, sửa, submit |
| `runemark open` picker hoặc `--brief <draft>` | Prompt briefing cho brief id | Có `session_key` và `brief_id` | `SKILL.md` hard rules, `protocols/briefing.md` | Brief status `draft`, review state `new`/`submitted`/`changed`, next action suy từ state | 11 tool; agent đọc/sửa/submit brief |
| Gate trên panel | Không có prompt mới | Session cũ vẫn giữ brief tới khi nhả hoặc hết lease | Theo lần model call kế tiếp | Lần lấy context kế tiếp thấy `ready` hoặc `dropped` | Không có tool human; agent chờ duyệt |
| `runemark open` với brief `ready` tạo hoặc tiếp tục run | `Continue the active run.` | Có `session_key`, `brief_id`, `run_id` | `SKILL.md` hard rules, protocol theo phase run | Phase `executing`, `waiting-human` hoặc `wrapping`; verify tối đa 5 item, item khóa tách riêng, wrap issues dry-run, next action suy từ state | 11 tool; agent đọc brief/run/journal, cập nhật verify, journal, wrap |
| Run phase `executing` | Không có prompt mới | Như trên | `protocols/executing.md` | Phase `executing`; next action theo item agent/human hoặc item khóa | `brief_get`, `run_get`, `journal_search`, `journal_add`, `verify_update` |
| Run phase `waiting-human` | Không có prompt mới | Như trên | `protocols/executing.md` | Phase `waiting-human`; yêu cầu dừng và nhờ human chốt mục `chờ-human` | Agent không tự đóng mục human; chờ human chốt trên panel |
| Run phase `wrapping` | Không có prompt mới | Như trên | `protocols/wrapping.md` | Phase `wrapping`; liệt kê wrap issues dry-run và next action tương ứng | `verify_update`, `journal_add`, `wrap_request`; lỗi wrap trả issue có cấu trúc |
| Run phase `done` | Không có prompt mới | Như trên | Không inject protocol mới | Phase `done`; bảo báo kết quả và dừng | Không được gọi tool runemark |

## Chi tiết từng giai đoạn

### 1. Seed hoặc mở draft briefing

**Xảy ra khi:** human chạy `runemark open <seed>` trong repo chưa có brief, hoặc `runemark open` / `runemark open --brief <slug|id>` chọn draft briefing.

- `runemark open` resolve project theo `--project`, git remote hoặc root commit, tên project duy nhất, rồi fallback `local:<repo-root>` hoặc `local:<cwd>`. Chi tiết ở [specs/open-selection.md](specs/open-selection.md).
- Ở terminal TTY, nếu không có `--brief`, seed hay `--project`, lệnh gọi `/api/projects/:id/open-options` và hiện TUI picker OpenTUI các brief hiện có kèm review state, active run, resume target, dấu busy nếu session khác đang live, cùng `[+] New brief`. Chọn `[+] New brief` mở màn nhập seed inline; renderer destroy và chờ khôi phục terminal trước khi spawn host. Non-TTY hoặc test truyền `pickerIO` dùng fallback readline; non-TTY không có picker giữ thứ tự tự động cũ: active run, ready brief, draft brief.
- Trước khi spawn host, lệnh reserve session qua `POST /api/sessions/reserve` bằng human token. Với brief đã chọn, brief đang bị session khác giữ trả `brief_busy` trừ khi có `--takeover`.
- Seed briefing reserve session chưa có `brief_id`; draft briefing reserve session với `brief_id`. Nếu draft đã có session cũ, reserve trả `resume`; lệnh đặt `RUNEMARK_SESSION_KEY`, ghi binding file, in `runemark: resuming session <id> (host <hostRef>)`, và spawn host cũ với `--session <sessionId>` không kèm prompt. Chưa có session cũ thì tạo session OpenCode mới qua API, ghi binding, rồi spawn với `--session <sessionId> --prompt`.

**Agent nhận được:**

- Prompt seed: `Runemark seed: <seed> Project <projectId>. Follow skill work protocol briefing: create a draft brief with brief_create, then call brief_submit. Do not edit code or start a run. Ask at most three questions with defaults.`
- Hoặc prompt draft: `Runemark briefing for brief <briefId>. Follow skill work protocol briefing: read the brief with brief_get, update it with brief_update, then brief_submit. Do not edit code or start a run.`
- Global `AGENTS.md` trigger, env session, hard rules của `SKILL.md`, `protocols/briefing.md` và Runemark context block.
- Với seed chưa có brief, block ghi project id, `No brief bound to this session yet.`, hướng dẫn đọc repo/seed rồi gọi `brief_create`. Sau khi `brief_create` tạo draft, lần lấy context kế tiếp claim draft đó vào session và block chuyển sang brief status `draft`, review state `new`.
- Với draft đã chọn, block ghi `Brief status: draft. Review state: new|submitted|changed.` cùng next action suy từ state. Không có câu hard-code `brief_get`/`brief_update`/`brief_submit` cho mọi lượt.
- 11 MCP tool vẫn xuất hiện vì MCP `runemark` cấu hình ở cấp OpenCode.

**Agent làm:** đọc seed, repo, issue/PR nếu có; hỏi tối đa ba câu kèm mặc định; tạo hoặc cập nhật brief draft bằng `brief_create`/`brief_update`; gọi `brief_submit` để đặt `submitted_at` và báo human duyệt. Agent không được sửa code, không được tạo run; server cũng từ chối agent mở run.

**Kết thúc:** brief vẫn `draft`, chờ human duyệt trên panel hoặc CLI. Session vẫn giữ claim tới khi host thoát, bị takeover, hoặc lease hết hạn.

### 2. Gate duyệt brief

**Xảy ra khi:** human bấm duyệt trên panel hoặc gọi CLI human. `approveBrief` chỉ nhận actor human, chỉ duyệt brief `draft`, đổi status sang `ready`, đặt `ready_at`, đặt `submitted_at` nếu brief chưa có, ghi journal `gate_approved`.

**Injection:** không có prompt hay context mới tự động đẩy vào chat. Nếu session briefing còn sống, lần gọi context kế tiếp đọc state mới và block chuyển sang `Brief status: ready` với hướng dẫn chờ human mở run. Snapshot chưa được tạo ở bước này; `brief_snapshot` được chụp khi `startRun` mở run đầu tiên.

**Nhánh khác:**

- Human bỏ brief: `dropBrief` chỉ nhận human, từ chối brief `done`, đổi status sang `dropped` và ghi journal `brief_changed` với decision `brief dropped`. Brief `dropped` không sửa, không mở run.
- Brief `ready` chưa có run active mà bị sửa brief hoặc verify: brief quay về `draft`, `ready_at` thành null, `submitted_at` cũ giữ nguyên nên review state `changed`, phải duyệt lại.
- Human sửa brief/verify khi brief `ready`: mọi thao tác sửa trên panel cần reason và ghi journal `brief_changed` hoặc `verify_*`.
- Sửa draft sau khi đã submit cũng làm `updated_at > submitted_at`, review state thành `changed` cho tới khi agent submit lại hoặc human duyệt.

### 3. Mở hoặc tiếp tục run

**Xảy ra khi:** human chọn brief `ready` trong picker, chạy `runemark open --brief <slug|id>`, hoặc chạy non-TTY không có seed để lệnh tự chọn active run, ready brief, rồi draft brief.

- Brief `ready` chưa có run active: server gọi `startRun` bằng human token, tạo attempt mới, chụp `brief_snapshot`, ghi journal `run_started`.
- Brief `ready` đang có run active: dùng lại run đó, không tạo attempt mới.
- Lệnh reserve session với `brief_id`. Nếu brief đã có session cũ (từ briefing hoặc run trước) trong `agent_sessions` hoặc `run_sessions`, server trả `resume`, lệnh ghi binding file, in `runemark: resuming session <id> (host <hostRef>)` và spawn host cũ với `opencode --session <sessionId>` không kèm prompt. Nếu chưa có session cũ, lệnh tạo session OpenCode mới qua API, ghi binding rồi spawn `opencode --session <sessionId> --prompt "Continue the active run."`. Run mới ghi `runs.host` theo host đang dùng.
- Khi host process con thoát, lệnh gọi `POST /api/sessions/release` bằng human token để nhả session ngay.

**Agent nhận được:**

- Env `RUNEMARK_SESSION_KEY`, `RUNEMARK_BRIEF_ID`, `RUNEMARK_RUN_ID`, `RUNEMARK_PHASE` cùng `RUNEMARK_URL`, `RUNEMARK_CLI`, `RUNEMARK_SKILL_DIR`, `RUNEMARK_PROJECT_ID`, `RUNEMARK_HOST`; không có token human hay token MCP.
- Prompt `Continue the active run.`
- Global `AGENTS.md` trigger.
- Ở prompt đầu, plugin gọi `session attach` để gắn `session_id` vào `agent_sessions`, và gọi `attach --run --key` để gắn session vào run bằng session capability. Nếu session chưa từng gắn với run, server ghi `session_attached`; gắn lại cùng session ghi `session_resumed`.
- Trước mỗi model call, plugin gọi `context --key <key> --session <sessionID> --run <runId>`, cập nhật `last_seen_at` và inject hard rules của `SKILL.md`, protocol theo phase, và Runemark context block. Block đầu tiên thường có `Phase: executing.` hoặc `wrapping` nếu brief không còn mục nào mở, `Brief <slug> (briefId: <id>); run <attempt> (runId: <id>)`, `Protocol: protocols/...`, `Open verify: ...` hoặc `Verify: all items final.`, và `Next: ...` suy từ state.
- MCP tool và skill `work` như mô tả ở trên.

**Lỗi hiển thị rõ:** nếu `session attach`, `attach --run --key` hoặc lấy context lỗi, plugin inject `Runemark attach failed: <message>...` hoặc `Runemark pointer failed: <message>...` và bảo agent không dùng tool runemark, báo human. Plugin thử lại ở model call sau, đồng thời ghi event `attach_ok`/`attach_error`/`context_ok`/`context_error` vào adapter event log chung `adapter-events.jsonl` (không chứa token). `runemark doctor` đọc event cuối để báo lỗi runtime, kiểm `context-build` và `pointer-api` bằng MCP adapter token; các check riêng của OpenCode chỉ chạy khi thêm `--host opencode`.

### 4. Executing

**Xảy ra khi:** run active và pointer tính phase `executing`. Điều kiện là còn mục verify chưa final và còn việc cho agent hoặc còn mục human ở `chưa-làm`.

**Agent nhận được:**

- Hard rules của `SKILL.md` và protocol `protocols/executing.md` được inject trực tiếp, không phụ thuộc việc model có gọi skill tool hay không.
- Context block cập nhật trước mỗi model call. `Open verify` liệt kê tối đa 5 item còn mở, ưu tiên item nhóm agent trước rồi item nhóm human, mỗi item có `code`, `state`, `group`, `itemId`; còn lại ghi `+N more; call brief_get for all open items`. Item nhóm agent đang khóa nằm riêng ở `Locked verify: ...`.
- Next action suy từ state, không lặp `brief_get`, `run_get`, `journal_search` ở mọi lượt:
  - Có item agent bị khóa: `Next: ask the human to unlock ...; do not call verify_update on locked items.`
  - Còn item agent mở: `Next: work verify item <code> (itemId: ...), then update it with verify_update when the result is ready. Remaining open items are listed above.`
  - Không còn item agent mở nhưng còn item human `chưa-làm`: `Next: present <code> (itemId: ...) with evidence as chờ-human; do not close human items yourself.`
- Nếu human sửa brief sau gate, block thêm `Brief changed after gate: escalate material changes to the human before continuing.` và protocol `resuming.md` được inject thêm.

**Agent làm:** đọc brief/run bằng MCP khi cần; làm việc trên code; ghi journal tại decision point bằng `journal_add`; chạy bằng chứng thật cho mục nhóm agent và cập nhật bằng `verify_update`; với mục nhóm human, agent chỉ được đưa tới `chờ-human` hoặc `chưa-đạt` kèm evidence/reason, không được tự chốt `đạt` hay `chưa-kiểm`. Mọi thay đổi state phản ánh vào block ở lần lấy context kế tiếp. Server không lưu focus verify item; gợi ý lấy item đầu tiên theo thứ tự ưu tiên và tự chuyển item khi state đổi.

**Human có thể tác động song song:** sửa brief hoặc verify trên panel (có reason, ghi journal; snapshot run không đổi), thêm/sửa/xóa verify, chốt verdict mục human, unlock mục agent đang khóa. Các thay đổi này không push message vào agent; agent thấy ở lần lấy context hoặc MCP tool kế tiếp, hoặc khi human nói.

### 5. Waiting human

**Xảy ra khi:** pointer thấy không còn việc agent, không còn mục human `chưa-làm`, và có ít nhất một mục `chờ-human`.

**Agent nhận được:**

- Context block `Phase: waiting-human.`, liệt kê `Waiting human: V...`.
- Next action: dừng và nhờ human chốt các mục đó; không tự đóng mục human.
- Hard rules và protocol `protocols/executing.md` theo mapping phase hiện tại.

**Human làm:** chốt các mục human trên panel hoặc sửa trực tiếp item. Khi mục human thành final, lần lấy context kế tiếp của agent đổi phase sang `wrapping` nếu mọi mục đã final, hoặc về `executing` nếu còn việc khác. State machine vẫn từ chối agent đặt `đạt` hoặc `chưa-kiểm` cho mục human.

### 6. Wrapping

**Xảy ra khi:** mọi mục verify đều ở trạng thái final theo `isFinal` (đạt; hoặc chưa-đạt/chưa-kiểm có reason khác rỗng). Phase `wrapping` chỉ dựa trên trạng thái verify của brief; wrap gate còn kiểm thêm evidence, xác nhận của human và journal.

**Agent nhận được:**

- Hard rules và protocol `protocols/wrapping.md`.
- Context block `Phase: wrapping.`, `Verify: all items final.`, và `Wrap issues` lấy từ cùng logic kiểm của `wrapRun` ở chế độ dry-run: không đổi dữ liệu, không khóa item, không ghi journal.
- Next action suy từ wrap issues:
  - Không issue: `Next: call wrap_request to close the run.`
  - Chỉ có issue `self_fixable`: yêu cầu bổ sung evidence cho item liên quan rồi gọi `wrap_request`.
  - Có issue `needs_user` hoặc item bị khóa: yêu cầu hỏi human xử lý và không gọi `wrap_request` tiếp cho tới khi được gỡ.
  - Chỉ có `journal_empty`: yêu cầu thêm journal entry bằng `journal_add`, hoặc nhờ human `declareEmpty`.
- Nếu `Wrap issues` nhiều hơn 5, dòng ghi tối đa 5 issue đầu và `(+N more)`.

**Wrap gate ở server:** `wrapRun` kiểm mọi mục verify và journal bằng cùng logic dry-run:

- Mục `chưa-làm` trả `verify_unfinished`.
- Mục `chờ-human` trả `verify_waiting_human`.
- Mục `đạt` thiếu evidence trả `verify_evidence_missing`, `kind=self_fixable`.
- Mục `chưa-đạt` hoặc `chưa-kiểm` thiếu reason trả `verify_reason_missing`.
- Mục `chưa-làm` ở nhóm human trả `verify_unfinished`; mục human đã có state khác nhưng chưa do human chốt trả `verify_human_unconfirmed`.
- Mục agent đang bị khóa trả `verify_locked`.
- Chưa có journal entry của agent trả `journal_empty`, trừ khi human dùng `declareEmpty` trên panel hoặc CLI human.

Issue `needs_user` có `itemId` khóa item nhóm agent để agent không tự sửa tiếp cho tới khi human unlock hoặc human sửa item trực tiếp. Issue `self_fixable` không khóa item. Wrap bị từ chối ghi journal `wrap_rejected` và trả danh sách issue có `code`, `kind`, `message`, `itemId`. Wrap thành công ghi `verify_states`, đóng run với `outcome=wrapped`, ghi `run_wrapped`; human `declareEmpty` ghi thêm `wrap_declared_empty`.

### 7. Done

**Xảy ra khi:** `wrapRun` thành công, hoặc run đã đóng với outcome khác. Ở lần lấy context kế tiếp, block chuyển sang `Phase: done.` kèm `outcome: ...` và câu `Do not call runemark tools. Report the result to the human and stop.`

**Agent nhận được:** block `done` vẫn được inject nếu session còn `RUNEMARK_SESSION_KEY` hoặc `RUNEMARK_RUN_ID`; không inject hard rules hay protocol mới. Agent nên báo kết quả và dừng, không gọi tool runemark nữa. Việc chặn gọi tool sau khi done hiện là convention và kiểm bằng scenario eval, không phải hook cứng ở host.

**Sau run:**

- Brief vẫn `ready` nếu human chưa đánh dấu done; human có thể mở attempt mới bằng `runemark open` để chạy lại trên cùng brief.
- Human đánh dấu done trên panel khi brief `ready`, có ít nhất một run và mọi run đều `outcome=wrapped`; brief chuyển `done`, ghi journal `brief_changed` với decision `brief marked done`. Brief `done` read-only, không mở run mới.
- Run `abandoned` do human gọi `abandonRun` (chỉ actor human, cần reason) và chặn điều kiện mark done. Hiện panel và HTTP route chưa có nút abandon; đây là năng lực state machine chưa mở bề mặt.

## Các nhánh khác

### Resume, mở lại, nhiều session

- `runemark open` mở brief đang có active run sẽ dùng lại run đó, không tạo attempt mới.
- Mặc định `runemark open` mở lại session host cũ gần nhất của brief: lấy target theo `attached_at` mới nhất từ `run_sessions` của brief và `agent_sessions` có `session_id`, dùng `host_ref` cũ làm `RUNEMARK_HOST`, và spawn host đó với `--session <id>`. `agent_sessions` row khớp `(host_ref, session_id)` được reuse nên không tạo row trùng unique.
- Brief chưa từng có session host thì mới tạo session mới. Draft briefing, brief `ready` chuyển sang run, và active run đều resume session gần nhất; khi resume ở run mới, plugin gọi `attach --run` để ghi thêm row `run_sessions` cho session đó.
- Nếu brief đang có session live khác, picker đánh dấu brief là disabled và `runemark open` trả `brief_busy`; `--takeover` làm hết hạn claim cũ và tạo session mới thay vì resume đè lên session đang chạy.
- `run_sessions` vẫn lưu nhiều session id cho một run khi có takeover hoặc session cũ từ trước; `agent_sessions` giữ claim/lease phục vụ kiểm busy.
- Context block được dựng lại theo state hiện tại của run và brief ở mỗi model call, nên session resume vẫn thấy phase mới nhất. Khi brief lệch snapshot, protocol `resuming.md` được thêm vào injection.
- Không có cơ chế tự gửi message khi human đổi state; agent chỉ thấy khi model call tiếp theo chạy hoặc khi human nhắn.
- Nếu host thoát bình thường, `runemark open` release session. Nếu tiến trình bị kill đột ngột, session vẫn bị coi là live cho tới khi lease TTL hết hạn, hoặc được giải phóng bằng `--takeover`.
- Chưa có option tạo session mới hoặc chọn host mới cho brief đã có session; hai option đó nằm trong [roadmap.md](roadmap.md). Bản này chỉ có launcher `opencode`; target có host khác báo lỗi rõ.

### Sửa brief sau gate

- Brief có run active: human sửa brief hoặc verify phải kèm reason, ghi journal `brief_changed`; snapshot của run không đổi; pointer thêm cảnh báo `Brief changed after gate...` và inject thêm `protocols/resuming.md`.
- Brief `ready` không có run active: sửa brief hoặc verify làm brief quay về `draft`, `ready_at` null, review state `changed`.
- Brief `draft`: sửa nội dung hoặc verify làm `updated_at` mới hơn `submitted_at`, review state thành `changed` cho tới lần submit kế tiếp.
- Agent không có tool sửa định nghĩa, thêm, xóa hay unlock verify; agent chỉ `brief_update` theo luật của tool và `verify_update` theo ma trận quyền.

### Kết thúc khác của brief và run

- `dropped`: human bỏ brief chưa `done`; không sửa, không mở run.
- `abandoned`: human đóng run đang mở kèm reason; run không đóng được nữa nhưng không phải `wrapped`, nên brief chưa thể `done` theo luật hiện tại.
- `stalled`: chỉ là nhãn hiển thị cho run chưa đóng quá lâu; chưa có ngưỡng tự động trong code.

## Giới hạn hiện tại

- Host adapter đã hiện thực trong repo là plugin OpenCode. Hợp đồng chung cho OpenCode và DSH nằm ở [specs/host-adapter-contract.md](specs/host-adapter-contract.md); adapter DSH chưa có trong code.
- MCP đã enforce binding scope theo session live và theo project/brief/active run; tool sai scope bị từ chối bằng `binding_missing`/`binding_mismatch`. Việc dừng hẳn ở phase `done` vẫn dựa vào context block và eval, chưa có khóa riêng theo phase done.
- Token boundary: human token chỉ CLI/panel và đọc file `human.token`; MCP adapter token (`agent.token`, role `agent`) chỉ `runemark mcp` giữ và `/api/tools` yêu cầu role này. Plugin dùng session capability tokenless cho `session attach`/`context`/`attach --run --key`; CLI adapter không fallback `human.token`; `runemark open` không truyền token vào env host. Cùng OS user vẫn là residual risk vì token là file 0600 cùng user; eval dùng bwrap, CLI bridge tokenless và fixture không token để chứng minh cách ly.
- `abandonRun` có trong state machine nhưng chưa có route HTTP hay nút trên panel.
- Chưa lưu focus verify item mà agent đang làm; pointer gợi ý item đầu tiên theo thứ tự ưu tiên.
- Chỉ mục `## Hard rules` của `SKILL.md` và protocol theo phase được tự inject; reference chi tiết vẫn đọc qua skill tool hoặc MCP khi cần.
- `runemark open` luôn mở lại session gần nhất của brief, kể cả khi brief vừa tạo run mới; chưa có lựa chọn tạo session mới độc lập hoặc đổi sang host mới, xem [roadmap.md](roadmap.md).

## Nguồn

- Prompt, env, project resolution và picker: `src/open.ts`, `src/picker.ts`, `src/install.ts`.
- Runemark context block, review state và wrap dry-run: `src/pointer.ts`, `src/injected-context.ts`, `plugin/runemark.ts`.
- Session reserve/attach/release, lease và claim draft: `src/sessions.ts`, `src/server/api.ts`, `src/cli.ts`.
- Luật brief, run, verify và wrap: `src/state/machine.ts`, `docs/specs/state-machine.md`, `docs/specs/wrap-contract-hardening.md`.
- Chọn project/brief của `runemark open`: `docs/specs/open-selection.md`.
- Hợp đồng host adapter: `docs/specs/host-adapter-contract.md`.
- Skill, protocol và MCP tool: `skills/work/SKILL.md`, `skills/work/protocols/`, `docs/skills.md`.
- Thao tác human trên panel và journal đi kèm: `docs/features/panel.md`.
