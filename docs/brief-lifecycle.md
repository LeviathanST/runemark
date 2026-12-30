---
serve-purpose: Vòng đời brief từ seed tới done và những gì được inject vào session ở từng giai đoạn
status: implemented
updated-on: 2026-12-30
related-docs:
  - RECIPE.md
  - docs/architecture.md
  - docs/skills.md
  - docs/decisions.md
  - docs/specs/state-machine.md
  - docs/specs/open-selection.md
  - docs/specs/wrap-contract-hardening.md
  - docs/features/panel.md
---

# Brief lifecycle và injected context

Tài liệu này mô tả hành vi đang có trên `main`: brief đi qua những giai đoạn nào, ai làm gì ở từng giai đoạn, và lúc đó agent nhận được gì qua prompt, instructions, Runemark context block, skill hay MCP. Host hiện tại là OpenCode theo D45.

Có hai trục trạng thái cần phân biệt:

- **Brief status** trong store: `draft`, `ready`, `dropped`, `done`.
- **Run** của brief: mỗi lần mở là một `attempt`, có `outcome` `wrapped`, `abandoned` hoặc chưa đóng. Trạng thái run còn quyết định **phase** mà `pointerForRun` trả về: `executing`, `waiting-human`, `wrapping`, `done`.

Briefing không phải một pointer phase trong code hiện tại. Đó là giai đoạn trước run, khi brief còn `draft` hoặc vừa tạo từ seed.

## Hai trục trạng thái

### Brief status

| Status | Ý nghĩa | Chuyển tiếp chính |
|---|---|---|
| `draft` | Brief mới từ seed hoặc đang soạn; chưa duyệt gate | Human duyệt: `approveBrief` chuyển sang `ready`; human bỏ: `dropBrief` chuyển sang `dropped` |
| `ready` | Brief đã duyệt; có thể mở run | Mở run bằng `runemark open` hoặc human CLI; `markBriefDone` chuyển sang `done` khi có ít nhất một run và mọi run `outcome=wrapped`; human bỏ được sang `dropped` |
| `dropped` | Brief bị bỏ; terminal | Không sửa, không mở run |
| `done` | Brief hoàn tất; read-only | Không sửa, không mở run, không drop |

Agent không tự chuyển brief sang `ready` hay `done`. `brief_submit` chỉ kiểm tra brief còn `draft` và nhắc human duyệt; nó không đổi status.

### Run

- Tạo run chỉ bằng actor human: `runemark open`, `runemark run start`, hoặc panel gọi route run. `startRun` từ chối brief chưa `ready` và từ chối nếu brief đã có run chưa wrap.
- Lúc tạo run, server chụp `brief_snapshot` gồm các field của brief và định nghĩa verify item (code, group, text), ghi `attempt` mới và journal `run_started`.
- Một brief có thể có nhiều attempt; mỗi attempt chỉ mở khi attempt trước đã đóng (`wrapped` hoặc `abandoned`).
- Run đóng khi `wrapRun` thành công (`outcome=wrapped`) hoặc `abandonRun` (`outcome=abandoned`, chỉ human). `stalled` là nhãn hiển thị suy ra từ run chưa đóng quá lâu, chưa có ngưỡng trong code.
- Phase của run do `pointerForRun` tính từ trạng thái verify item:
  - `executing`: còn mục verify chưa final và còn việc cho agent hoặc còn mục human ở `chưa-làm`.
  - `waiting-human`: không còn việc agent, không còn mục human `chưa-làm`, và có ít nhất một mục `chờ-human`.
  - `wrapping`: mọi mục verify đã ở trạng thái final theo `isFinal`.
  - `done`: run đã có `wrappedAt` hoặc `outcome`.

## Các lớp được inject

Trước khi đi vào từng giai đoạn, đây là các lớp agent có thể nhận:

1. **Global `AGENTS.md` trigger.** `runemark setup` thêm vào `~/.config/opencode/AGENTS.md` dòng: khi user nhắc runemark hoặc session có Runemark context block, load skill `work` trước khi hành động; đọc trạng thái brief/run qua MCP, không tự suy từ chat; không có brief/run thì hỏi. Dòng này nằm ở instruction layer của OpenCode và có ở mọi session.
2. **Prompt đầu của `runemark open`.** Lệnh spawn `opencode --prompt <prompt>` với một prompt theo trường hợp: seed, draft briefing, hoặc `Continue the active run.`.
3. **Env của tiến trình host.** `runemark open` đặt `RUNEMARK_URL`, `RUNEMARK_CLI`, `RUNEMARK_TOKEN` (agent token). Chỉ khi có active run mới đặt thêm `RUNEMARK_RUN_ID`. Briefing không có `RUNEMARK_RUN_ID`.
4. **Runemark context block.** Plugin OpenCode chỉ chạy khi có `RUNEMARK_RUN_ID`; nó gọi `runemark pointer --run` trước mỗi model call và đẩy text vào instructions. Block này nằm ở instruction layer, không phải tin nhắn chat, không bị compaction cắt. Plugin cũng gọi `runemark attach --run <runId> --session <sessionID>` ở hook prompt đầu tiên để ghi session vào `run_sessions` và journal `session_attached` hoặc `session_resumed`.
5. **Skill `work`.** Skill catalog có mô tả `work`; body `SKILL.md` chỉ nằm trong context khi agent gọi skill tool. Body chứa hard rule, bảng phase và link tới `protocols/`, `reference/`, `examples/`. Agent đọc protocol theo phase hiện tại.
6. **MCP tool.** 11 tool được khai báo qua MCP server `runemark` trong `opencode.jsonc`; tool schema nằm trong request mỗi lượt, còn brief và journal chỉ được đọc khi agent gọi tool.
7. **Panel và state machine.** Panel human không nằm trong context của agent. Thay đổi từ panel chỉ phản ánh vào lần gọi `pointer` hoặc MCP tool kế tiếp. Server state machine là nơi giữ luật, không phải plugin.

## Tóm tắt injection theo giai đoạn

| Giai đoạn | Prompt đầu | `RUNEMARK_RUN_ID` | Runemark context block | Skill và protocol | MCP tool |
|---|---|---|---|---|---|
| `runemark open <seed>` | Prompt seed, project id | Không | Không | Trigger `AGENTS.md` mời load `work`; prompt nhắc protocol `briefing` | 11 tool có sẵn; agent tự gọi `brief_create`, `brief_update`, `brief_submit` |
| `runemark open --brief <draft>` | Prompt briefing cho brief id | Không | Không | Trigger `AGENTS.md` mời load `work`; prompt nhắc protocol `briefing` | 11 tool có sẵn; agent đọc/sửa/submit brief |
| Gate trên panel | Không có prompt mới | Không | Không | Không | Không |
| `runemark open --brief <ready>` tạo hoặc tiếp tục run | `Continue the active run.` | Có | Có, cập nhật trước mỗi model call: phase, brief/run id, protocol cần đọc, verify còn mở, waiting human, cảnh báo lệch snapshot, next action | Trigger `AGENTS.md` và block mời load `work`; agent đọc protocol theo phase | 11 tool; agent đọc brief/run/journal và cập nhật verify, journal, wrap |
| Run phase `executing` | Không có prompt mới | Có | Phase `executing` | `protocols/executing.md` | `brief_get`, `run_get`, `journal_search`, `journal_add`, `verify_update` |
| Run phase `waiting-human` | Không có prompt mới | Có | Phase `waiting-human`, yêu cầu dừng và hỏi human | `protocols/executing.md`; agent không được chốt mục human | Agent không nên gọi tool đóng mục human; chờ human chốt trên panel |
| Run phase `wrapping` | Không có prompt mới | Có | Phase `wrapping`, next action gọi `wrap_request` | `protocols/wrapping.md` | `verify_update`, `journal_add`, `wrap_request`; lỗi wrap trả issue có cấu trúc |
| Run phase `done` | Không có prompt mới | Có | Phase `done`, bảo báo kết quả và dừng | Không cần protocol mới | Không được gọi tool runemark |

## Chi tiết từng giai đoạn

### 1. Seed hoặc mở draft briefing

**Xảy ra khi:** human chạy `runemark open <seed>` trong repo chưa có brief, hoặc `runemark open --brief <draft>` / `runemark open` chọn draft briefing. `runemark open` resolve project từ git remote hoặc root commit, tạo project nếu chưa có, rồi spawn `opencode --prompt`.

**Agent nhận được:**

- Prompt seed: `Runemark seed: <seed> Project <projectId>. Follow skill work protocol briefing: create a draft brief with brief_create, then call brief_submit. Do not edit code or start a run. Ask at most three questions with defaults.`
- Hoặc prompt draft: `Runemark briefing for brief <briefId>. Follow skill work protocol briefing: read the brief with brief_get, update it with brief_update, then brief_submit. Do not edit code or start a run.`
- Global `AGENTS.md` trigger và skill catalog của host.
- Không có `RUNEMARK_RUN_ID`, nên plugin OpenCode không attach session và không chèn Runemark context block. Đây là khoảng trống đã biết: briefing chỉ dựa vào trigger và prompt, không có block trạng thái được inject mỗi lượt.
- 11 MCP tool vẫn xuất hiện vì MCP `runemark` cấu hình ở cấp OpenCode.

**Agent làm:** đọc seed, repo, issue/PR nếu có; hỏi tối đa ba câu kèm mặc định; tạo hoặc cập nhật brief draft bằng `brief_create`/`brief_update`; gọi `brief_submit` để báo human duyệt. Agent không được sửa code, không được tạo run; server cũng từ chối agent mở run.

**Kết thúc:** brief vẫn `draft`, chờ human duyệt trên panel hoặc CLI.

### 2. Gate duyệt brief

**Xảy ra khi:** human bấm duyệt trên panel hoặc gọi CLI human. `approveBrief` chỉ nhận actor human, chỉ duyệt brief `draft`, đổi status sang `ready`, đặt `ready_at`, ghi journal `gate_approved`.

**Injection:** không có prompt hay context mới tự động cho session đang mở. Nếu agent đang mở session briefing, nó chỉ biết kết quả khi human nói hoặc khi gọi lại tool. Snapshot chưa được tạo ở bước này; `brief_snapshot` được chụp khi `startRun` mở run đầu tiên.

**Nhánh khác:**

- Human bỏ brief: `dropBrief` chỉ nhận human, từ chối brief `done`, đổi status sang `dropped` và ghi journal `brief_changed` với decision `brief dropped`. Brief `dropped` không sửa, không mở run.
- Brief `ready` chưa có run active mà bị sửa brief hoặc verify: brief quay về `draft`, `ready_at` thành null, phải duyệt lại.
- Human sửa brief/verify khi brief `ready`: mọi thao tác sửa trên panel cần reason và ghi journal `brief_changed` hoặc `verify_*`.

### 3. Mở hoặc tiếp tục run

**Xảy ra khi:** human chạy `runemark open --brief <slug|id>` với brief `ready`, hoặc `runemark open` không có seed. Không có `--brief` thì `runemark open` chọn theo thứ tự: run chưa wrap, brief `ready` mới nhất, brief `draft` mới nhất.

- Brief `ready` chưa có run active: server gọi `startRun` bằng human token, tạo attempt mới, chụp `brief_snapshot`, ghi journal `run_started`.
- Brief `ready` đang có run active: dùng lại run đó, không tạo attempt mới.
- Sau khi có run, lệnh in `runemark: brief <slug> (<briefId>)`, in prompt `Continue the active run.`, và spawn `opencode --prompt` với `RUNEMARK_RUN_ID`.

**Agent nhận được:**

- Env `RUNEMARK_RUN_ID` cùng `RUNEMARK_URL`, `RUNEMARK_CLI`, `RUNEMARK_TOKEN`.
- Prompt `Continue the active run.`
- Global `AGENTS.md` trigger.
- Ở lần prompt đầu, plugin gọi `attach` để gắn session id vào run. Nếu session chưa từng gắn, server ghi `session_attached`; gắn lại cùng session ghi `session_resumed`.
- Trước mỗi model call, plugin gọi `pointer --run <runId>` và inject Runemark context block. Block đầu tiên thường có: `Phase: executing.` hoặc `wrapping` nếu brief không còn mục nào mở, `Brief <slug> (briefId: <id>); run <attempt> (runId: <id>)`, dòng protocol cần đọc, `Open verify: ...` hoặc `Verify: all items final.`, và câu `Next: ...`.
- MCP tool và skill `work` như mô tả ở trên.

**Lưu ý:** plugin hiện nuốt lỗi khi `attach` hoặc `pointer` thất bại (không log, không chèn cảnh báo). Nếu pointer lỗi, block có thể rỗng im lặng.

### 4. Executing

**Xảy ra khi:** run active và `pointerForRun` tính phase `executing`. Điều kiện là còn mục verify chưa final và còn việc cho agent hoặc còn mục human ở `chưa-làm`.

**Agent nhận được:**

- Context block cập nhật trước mỗi model call, gồm danh sách verify còn mở, các mục `waiting human` nếu có, cảnh báo nếu brief hiện tại lệch snapshot, và next action: gọi `brief_get`, `run_get`, làm các mục verify còn mở, `journal_search` trước khi đổi hướng đã ghi.
- Nếu human sửa brief sau gate, block thêm `Brief changed after gate: escalate material changes to the human before continuing.`
- Skill `work` và protocol `protocols/executing.md` khi agent load skill.

**Agent làm:** đọc brief/run bằng MCP; làm việc trên code; ghi journal tại decision point bằng `journal_add`; chạy bằng chứng thật cho mục nhóm agent và cập nhật bằng `verify_update`; với mục nhóm human, agent chỉ được đưa tới `chờ-human` hoặc `chưa-đạt` kèm evidence/reason, không được tự chốt `đạt` hay `chưa-kiểm`. Mọi thay đổi state phản ánh vào block ở lần gọi pointer kế tiếp.

**Human có thể tác động song song:** sửa brief hoặc verify trên panel (có reason, ghi journal; snapshot run không đổi), thêm/sửa/xóa verify, chốt verdict mục human, unlock mục agent đang khóa. Các thay đổi này không push message vào agent; agent thấy ở lần gọi pointer/tool tiếp theo hoặc khi human nói.

### 5. Waiting human

**Xảy ra khi:** `pointerForRun` thấy không còn việc agent, không còn mục human `chưa-làm`, và có ít nhất một mục `chờ-human`.

**Agent nhận được:**

- Context block `Phase: waiting-human.`, liệt kê `Waiting human: V...`.
- Next action: dừng và nhờ human chốt các mục đó; không tự đóng mục human.
- Protocol `protocols/executing.md` theo mapping hiện tại của pointer.

**Human làm:** chốt các mục human trên panel (hoặc sửa trực tiếp item). Khi mục human thành final, lần gọi pointer kế tiếp của agent sẽ đổi phase sang `wrapping` nếu mọi mục đã final, hoặc về `executing` nếu còn việc khác. State machine vẫn từ chối agent đặt `đạt` hoặc `chưa-kiểm` cho mục human.

### 6. Wrapping

**Xảy ra khi:** mọi mục verify đều ở trạng thái final theo `isFinal` (đạt; hoặc chưa-đạt/chưa-kiểm có reason khác rỗng). Lưu ý: phase `wrapping` chỉ dựa trên trạng thái verify của brief; wrap gate còn kiểm thêm evidence, xác nhận của human và journal.

**Agent nhận được:**

- Context block `Phase: wrapping.`, `Verify: all items final.`, dòng protocol `protocols/wrapping.md`, và next action kiểm verify/journal rồi gọi `wrap_request`.
- Skill `work` và protocol `protocols/wrapping.md` khi agent load skill.

**Wrap gate ở server:** `wrapRun` kiểm mọi mục verify và journal:

- Mục `chưa-làm` trả `verify_unfinished`.
- Mục `chờ-human` trả `verify_waiting_human`.
- Mục `đạt` thiếu evidence trả `verify_evidence_missing`, `kind=self_fixable`.
- Mục `chưa-đạt` hoặc `chưa-kiểm` thiếu reason trả `verify_reason_missing`.
- Mục `chưa-làm` ở nhóm human trả `verify_unfinished`; mục human đã có state khác nhưng chưa do human chốt trả `verify_human_unconfirmed`.
- Mục agent đang bị khóa trả `verify_locked`.
- Chưa có journal entry của agent trả `journal_empty`, trừ khi human dùng `declareEmpty` trên panel hoặc CLI human.

Issue `needs_user` có `itemId` khóa item nhóm agent để agent không tự sửa tiếp cho tới khi human unlock hoặc human sửa item trực tiếp. Issue `self_fixable` không khóa item. Wrap bị từ chối ghi journal `wrap_rejected` và trả danh sách issue có `code`, `kind`, `message`, `itemId`. Wrap thành công ghi `verify_states`, đóng run với `outcome=wrapped`, ghi `run_wrapped`; human `declareEmpty` ghi thêm `wrap_declared_empty`.

### 7. Done

**Xảy ra khi:** `wrapRun` thành công, hoặc run đã đóng với outcome khác. Ở lần gọi pointer kế tiếp, block chuyển sang `Phase: done.` kèm `outcome: ...` và câu `Do not call runemark tools. Report the result to the human and stop.`

**Agent nhận được:** block `done` vẫn được inject nếu session còn `RUNEMARK_RUN_ID`; không có protocol mới. Agent nên báo kết quả và dừng, không gọi tool runemark nữa. Việc chặn gọi tool sau khi done hiện là convention và kiểm bằng scenario eval, không phải hook cứng ở host.

**Sau run:**

- Brief vẫn `ready` nếu human chưa đánh dấu done; human có thể mở attempt mới bằng `runemark open` để chạy lại trên cùng brief.
- Human đánh dấu done trên panel khi brief `ready`, có ít nhất một run và mọi run đều `outcome=wrapped`; brief chuyển `done`, ghi journal `brief_changed` với decision `brief marked done`. Brief `done` read-only, không mở run mới.
- Run `abandoned` do human gọi `abandonRun` (chỉ actor human, cần reason) và chặn điều kiện mark done. Hiện panel và HTTP route chưa có nút abandon; đây là năng lực state machine chưa mở bề mặt.

## Các nhánh khác

### Resume, mở lại, nhiều session

- `runemark open` không có seed chọn active run trước, nên mở lại session khi run chưa wrap sẽ dùng lại run đó.
- Mỗi session mới được plugin attach vào cùng run; `run_sessions` lưu nhiều session id cho một run.
- Context block được dựng lại theo state hiện tại của run và brief ở mỗi model call, nên session resume vẫn thấy phase mới nhất.
- Không có cơ chế tự gửi message khi human đổi state; agent chỉ thấy khi model call tiếp theo chạy hoặc khi human nhắn.

### Sửa brief sau gate

- Brief có run active: human sửa brief hoặc verify phải kèm reason, ghi journal `brief_changed`; snapshot của run không đổi; pointer thêm cảnh báo `Brief changed after gate...`.
- Brief `ready` không có run active: sửa brief hoặc verify làm brief quay về `draft`, `ready_at` null.
- Agent không có tool sửa định nghĩa, thêm, xóa hay unlock verify; agent chỉ `brief_update` theo luật của tool và `verify_update` theo ma trận quyền.

### Kết thúc khác của brief và run

- `dropped`: human bỏ brief chưa `done`; không sửa, không mở run.
- `abandoned`: human đóng run đang mở kèm reason; run không đóng được nữa nhưng không phải `wrapped`, nên brief chưa thể `done` theo luật hiện tại.
- `stalled`: chỉ là nhãn hiển thị cho run chưa đóng quá lâu; chưa có ngưỡng tự động trong code.

## Giới hạn hiện tại trên `main`

- Briefing không có Runemark context block; chỉ dựa vào global `AGENTS.md` trigger, prompt đầu và skill `work`.
- Plugin không tự nạp skill `work`; nếu model bỏ qua trigger thì hard rule trong skill không xuất hiện, trừ các luật nằm trong tool description và error message.
- Lỗi `attach` và `pointer` trong plugin bị bỏ qua im lặng; pointer lỗi có thể làm context block biến mất.
- Session-run binding chưa được enforce ở MCP; server state machine kiểm quyền và trạng thái, còn việc agent chỉ gọi tool trong đúng phase dựa vào context, skill và eval.
- `abandonRun` có trong state machine nhưng chưa có route HTTP hay nút trên panel.

## Nguồn

- Prompt, env và cách spawn host: `src/open.ts`, `src/install.ts`.
- Runemark context block và phase tính từ verify: `src/pointer.ts`, `plugin/runemark.ts`.
- Luật brief, run, verify và wrap: `src/state/machine.ts`, `docs/specs/state-machine.md`, `docs/specs/wrap-contract-hardening.md`.
- Chọn brief của `runemark open`: `docs/specs/open-selection.md`.
- Skill, protocol và MCP tool: `skills/work/SKILL.md`, `skills/work/protocols/`, `docs/skills.md`.
- Thao tác human trên panel và journal đi kèm: `docs/features/panel.md`.
