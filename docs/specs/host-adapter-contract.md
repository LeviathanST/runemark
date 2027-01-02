---
serve-purpose: Hợp đồng host adapter để agent luôn nhận luật, context và binding của runemark trên mọi host
status: draft
updated-on: 2026-12-31
related-docs:
  - RECIPE.md
  - docs/architecture.md
  - docs/principles.md
  - docs/decisions.md
  - docs/skills.md
  - docs/specs/state-machine.md
  - docs/specs/wrap-contract-hardening.md
  - docs/specs/open-selection.md
  - docs/specs/store-schema.md
  - docs/open-questions.md
---

# Feature: Host adapter contract

## Mục tiêu

Chốt một hợp đồng host adapter chung để agent bám vào runemark thay vì chỉ được nhắc. Adapter phải tự đưa luật của skill `work` và protocol theo phase vào context trước mỗi model call, chèn Runemark context block cho cả briefing lẫn active run, gắn session vào brief/run và hiện lỗi thay vì im lặng. MCP chỉ phục vụ brief/run thuộc phạm vi session đã bind. Hành vi giống nhau giữa OpenCode và DSH; host adapter giữ mỏng, còn server và state machine vẫn là biên luật. Pointer chỉ báo state thật và gợi ý suy từ state, không hard-code next action theo kiểu đoán agent chưa làm gì. Mỗi lần chạy eval còn phải ghi lại injected context và waste rating để thấy chi phí token và phần dư thừa, không chỉ pass/fail.

## Phạm vi

- Trong: env contract giữa `runemark open` và host; nội dung host tự inject (hard rule, protocol, context block); session reserve/claim/lease, attach session và xử lý lỗi; pointer state-aware cho briefing và active run (review state `new`/`submitted`/`changed`, giới hạn verify hiển thị, locked item, wrap dry-run); binding brief/run ở MCP; tách token agent và human; yêu cầu eval, fixture cô lập và đo waste rating của injected context; áp dụng cho OpenCode và DSH.
- Ngoài: đổi enum brief status hoặc verify state; panel; thêm MCP tool (vẫn 11 tool); picker và project resolution thuộc [open-selection.md](open-selection.md); guard chặn từng hành động ở host (`tools/pre-execute`, `agent/turn-stopping` chỉ là backstop thử nghiệm ở spec khác); packaging và launcher chi tiết của DSH; multi-machine.

## Mô hình dữ liệu

Thêm vào store theo [store-schema.md](store-schema.md):

- `briefs.submitted_at` nullable. `brief_submit` đặt `submitted_at = now()`; `approveBrief` đặt `submitted_at` nếu đang null; mọi thay đổi field brief hoặc định nghĩa verify khi brief còn `draft` cập nhật `briefs.updated_at`.
- Bảng `agent_sessions` lưu session claim/lease của host adapter: `session_key`, `session_id` nullable, `host_ref`, `project_id`, `brief_id` nullable, `attached_at`, `last_seen_at`.

Review state của brief `draft` suy từ `submitted_at` và `updated_at`:

| Review state | Điều kiện |
|---|---|
| `new` | `submitted_at` null |
| `submitted` | `submitted_at` khác null và `updated_at <= submitted_at` |
| `changed` | `submitted_at` khác null và `updated_at > submitted_at` |

`brief.status` vẫn giữ bốn giá trị `draft`, `ready`, `dropped`, `done`. Brief `ready` không có run active bị sửa thì quay về `draft` và vì `submitted_at` vẫn khác null nên review state thành `changed`.

Session claim/lease:

- `agent_sessions.session_key` sinh ngẫu nhiên khi `runemark open` reserve session; là khoá capability để plugin attach và touch.
- Một session là `live` nếu `last_seen_at >= now - lease_ttl`. `lease_ttl` mặc định 300 giây và đọc từ `RUNEMARK_SESSION_LEASE_SECONDS` nếu có.
- Một brief bị coi là `busy` nếu có session khác đang `live` và trỏ tới `brief_id` đó.
- `run_sessions` hiện có vẫn lưu session gắn với run để tương thích dữ liệu và journal attach; `agent_sessions` phụ trách claim/lease của briefing và kiểm busy trước khi spawn host.

Phiên làm việc của agent có binding scope gồm `projectId`, `briefId` nếu có, `runId` nếu có và `phase` (`briefing` hoặc `run`). Scope này được truyền qua env tới host và tiến trình MCP con.

## Luồng chính

### UC-1: `runemark open` reserve session và truyền ngữ cảnh cho host

1. `runemark open` chọn project và brief theo [open-selection.md](open-selection.md).
2. Trước khi spawn host, lệnh gọi `POST /api/sessions/reserve` bằng human token với `hostRef`, `projectId`, `briefId` nếu đã chọn. Nếu brief đã có session cũ trong `run_sessions` hoặc `agent_sessions` và không có session live khác, server reuse row `agent_sessions` khớp `(host_ref, session_id)` hoặc tạo row với `session_id` cũ, rồi trả `resume: { sessionId, hostRef }`. Nếu không có session cũ, server tạo `session_key` và row `agent_sessions` với `session_id` null. Nếu brief đang có session live khác, server trả `brief_busy` trừ khi lệnh có `--takeover`; với `--takeover`, claim cũ bị expire và `resume` là null để tạo session mới.
3. Lệnh đặt env:
   - `RUNEMARK_URL`, `RUNEMARK_CLI`, `RUNEMARK_SKILL_DIR` (đường dẫn tuyệt đối tới `skills/work` của package runemark).
   - `RUNEMARK_PROJECT_ID` luôn có khi session mở từ runemark.
   - `RUNEMARK_BRIEF_ID` khi đã có brief (draft briefing hoặc active run).
   - `RUNEMARK_RUN_ID` khi session gắn với run.
   - `RUNEMARK_PHASE` là `run` khi có `RUNEMARK_RUN_ID`, còn lại `briefing`.
   - `RUNEMARK_HOST` tên host (`opencode`, `dsh-tui`).
   - `RUNEMARK_SESSION_KEY` khoá session vừa reserve.
   - Không đặt token human hay token MCP vào env của host/shell. Plugin dùng session capability (`RUNEMARK_SESSION_KEY` + host session id) cho các route session; tiến trình `runemark mcp` tự đọc MCP adapter token (`agent.token`, role `agent`) từ file ngoài env host. Không ghi token vào prompt, context block hay log.
4. Prompt đầu giữ nguyên: briefing prompt cho draft/seed, `Continue the active run.` cho ready run.
5. Nếu `resume` khác null, lệnh dùng session id cũ và spawn `opencode --session <sessionId>` không kèm `--prompt`; nếu `resume` null, lệnh tạo session OpenCode mới qua `opencode api post /api/session` với `location.directory` bằng `cwd` rồi spawn `opencode --session <sessionId> --prompt <prompt>`. Trước khi spawn, lệnh ghi binding file quyền 0600 tại `RUNEMARK_BINDING_DIR` (mặc định `~/.local/share/runemark/bindings`), tên `<encodeURIComponent(sessionId)>.json`, gồm `url`, `cli`, `skillDir`, `sessionKey`, `hostRef`, `briefId`, `runId`, `projectId`, `eventLog`; không chứa token hay đường dẫn token. Cả hai trường hợp đều chạy trên OpenCode server dùng chung, không dùng `--standalone`. Nếu `resume` khác null, lệnh in `runemark: resuming session <sessionId> (host <hostRef>)`. Binding file bị xóa sau khi host process con thoát.
6. Session mở bình thường, không qua `runemark open`, không có các env trên; adapter không inject Runemark context block và MCP từ chối tool call theo UC-5.
7. Sau khi host process con thoát, lệnh gọi `POST /api/sessions/release` để trả claim về trạng thái không live.

### UC-2: Host tự nạp skill và protocol theo phase

1. Khi session có `RUNEMARK_BRIEF_ID`, `RUNEMARK_RUN_ID`, `RUNEMARK_PROJECT_ID` hoặc `RUNEMARK_SESSION_KEY`, trước mỗi model call adapter đọc `SKILL.md` và protocol phase hiện tại từ `RUNEMARK_SKILL_DIR`:
   - Briefing: hard rule của `SKILL.md` và `protocols/briefing.md`.
   - Active run phase `executing` hoặc `waiting-human`: hard rule và `protocols/executing.md`; nếu session resume hoặc brief lệch snapshot, thêm `protocols/resuming.md`.
   - Phase `wrapping`: hard rule và `protocols/wrapping.md`.
   - Phase `done`: không thêm protocol; chỉ stop rule từ pointer.
2. Adapter inject các luật này dưới dạng system prompt section hoặc instruction entry ổn định theo session, không ghi thành message lặp lại trong lịch sử. Nội dung phải được dựng lại sau compaction và resume.
3. `skills/work` là nguồn duy nhất; adapter không chép lại luật thành bản thứ hai trong code. Test lint kiểm tra các file skill tồn tại và map phase đúng.
4. Việc tự nạp này thay thế yêu cầu model phải gọi skill tool. Skill tool vẫn dùng để đọc reference hoặc protocol chi tiết khi cần.

### UC-3: Runemark context block cho briefing và active run

1. Adapter lấy context block bằng CLI `runemark context --key <sessionKey> --session <host session id> [--run <runId>]` bằng session capability, không cần actor token. Lệnh này cập nhật `last_seen_at`, nhận diện session claim hiện tại và trả block cho đúng target của session. Các lệnh debug/direct vẫn giữ nhưng dùng `RUNEMARK_TOKEN` env (không fallback `human.token`):
   - `runemark pointer --run <runId>` cho active run.
   - `runemark pointer --brief <briefId>` cho briefing đã có brief.
   - `runemark pointer --project <projectId>` cho project chưa có brief được bind.
2. Pointer active run giữ các nội dung: phase, brief slug/id, run attempt/id, verify còn mở kèm `itemId`, waiting human, cảnh báo brief lệch snapshot, stop rule. Bổ sung:
   - `Open verify` hiển thị tối đa 5 item mở, ưu tiên item nhóm agent trước rồi item nhóm human ở `chưa-làm`, mỗi item gồm `code`, `state`, `group`, `itemId`; còn lại ghi `+N more; call brief_get for all open items`.
   - Item đang bị khóa (`locked_at` khác null) liệt kê riêng ở dòng `Locked verify: ...`, không nằm trong danh sách actionable.
   - Phase `wrapping` liệt kê `Wrap issues` suy từ cùng logic kiểm của `wrapRun` ở chế độ dry-run, không đổi dữ liệu, không khóa item, không ghi journal.
3. Pointer briefing:
   - Khi session chưa có brief: ghi project id và `Next: read the repo and seed, then call brief_create for project "<projectId>". Call brief_submit when the brief is ready.` Không lặp lại hướng dẫn đọc seed sau khi brief đã được bind.
   - Khi có brief: ghi `Brief status: <status>. Review state: new|submitted|changed.` (chỉ áp dụng review state khi status `draft`), protocol briefing và next action suy từ state:
     - `new`: `Next: complete the draft per the briefing protocol, then call brief_submit when ready.`
     - `submitted`: `Waiting for human review and approval. Do not edit code or start a run.` Không yêu cầu gọi thêm tool.
     - `changed`: `Brief changed after submission; status is draft. Tell the human to review and approve before continuing.` Không yêu cầu tự submit lại hay sửa code.
     - `ready`: `Brief approved; wait for the human to open a run.`
     - `dropped` hoặc `done`: `Brief is <status>; do not act on it and ask the human how to proceed.`
   - Không dùng câu hard-code kiểu "call brief_get, update with brief_update, then brief_submit" cho mọi lượt.

4. Next action cho active run phải suy từ state server giữ, không nhắc lại các việc agent có thể đã làm:
   - Không đưa `brief_get`, `run_get`, `journal_search` vào `Next` của mọi lượt; các bước đọc/kiểm tra nằm trong protocol và hard rule.
   - Phase `executing`:
     - Nếu có item agent đang khóa: `Next: ask the human to unlock <codes/itemId>; do not call verify_update on locked items.`
     - Nếu không có item agent khóa và còn item agent mở: `Next: work verify item <code> (<itemId>), then update it with verify_update when the result is ready. Remaining open items are listed above.`
     - Nếu không còn item agent mở nhưng còn item human `chưa-làm`: `Next: present <code> (<itemId>) with evidence as chờ-human; do not close human items yourself.`
   - Phase `waiting-human`: yêu cầu dừng và nhờ human chốt các mục đang `chờ-human`, không tự đóng mục human.
   - Phase `wrapping`:
     - Không có issue: `Next: call wrap_request to close the run.`
     - Chỉ có issue `self_fixable`: `Next: add evidence for <codes/itemId>, then call wrap_request.`
     - Có issue `needs_user` hoặc item bị khóa: `Next: ask the human to resolve <codes/itemIds>; do not call wrap_request again until resolved.`
     - Chỉ có `journal_empty`: `Next: add an agent journal entry with journal_add, or ask the human to declare the run empty.`
     - `Next` không giục gọi `wrap_request` khi server vẫn đang từ chối wrap.
   - Phase `done`: `Do not call runemark tools. Report the result to the human and stop.`
   - Server không lưu focus verify item; gợi ý item đầu tiên chỉ theo thứ tự ưu tiên ở trên. Sau khi agent gọi `verify_update` làm item chuyển state, pointer tự cập nhật sang item kế tiếp.
5. Adapter inject block vào vị trí instructions hoặc system prompt trước mỗi model call; block không bị compaction cắt và phải cập nhật khi state đổi.
6. Không inject toàn bộ brief hay journal; agent đọc qua MCP.

### UC-4: Attach session, cập nhật lease và lỗi phải hiện rõ

1. Plugin resolve binding của `sessionID` từ binding file trước, fallback env `RUNEMARK_SESSION_KEY`/`RUNEMARK_RUN_ID` cho adapter chạy độc lập như eval. Cùng session id có binding mới thì plugin gọi attach lại theo binding mới thay vì cache session id.
2. Ở prompt đầu tiên của binding, plugin gọi `runemark session attach --key <sessionKey> --session <host session id> --host-ref <host>` bằng session capability để gắn `session_id` vào row `agent_sessions`, idempotent. Với active run, plugin gọi `runemark attach --run <runId> --session <host session id> --host-ref <host> --key <sessionKey>` để ghi `run_sessions` và journal `session_attached` hoặc `session_resumed`.
3. Trước mỗi model call, plugin gọi `runemark context --key <sessionKey> --session <host session id> [--run <runId>]` với `RUNEMARK_URL` và `RUNEMARK_SKILL_DIR` lấy từ binding, không truyền `RUNEMARK_TOKEN`; server cập nhật `last_seen_at` và trả context block.
4. Nếu attach hoặc context lỗi, adapter thử lại ở model call sau và inject cảnh báo vào context block:
   `Runemark attach failed: <message>. Do not use runemark tools; report to the human.`
   hoặc
   `Runemark pointer failed: <message>. Do not use runemark tools; report to the human.`
5. Lỗi attach/context được ghi vào adapter event log chung `adapter-events.jsonl` (hoặc `RUNEMARK_ADAPTER_LOG`) dạng JSONL, sự kiện `attach_ok`, `attach_error`, `context_ok`, `context_error` kèm `at`, `sessionId`, `hostRef`, `url`, `runId`, `error`; không ghi token. `runemark doctor` mặc định chỉ chạy core check host-neutral (`database`, token, `server`, `context-build`, `pointer-api`, `service-file`, `adapter-runtime` đọc event cuối); muốn kiểm cấu hình OpenCode thì chạy `runemark doctor --host opencode`. Session chưa attach thành công không được coi là đã bind.

### UC-5: Binding ở MCP

1. Tiến trình MCP server nhận binding scope qua env (`RUNEMARK_PROJECT_ID`, `RUNEMARK_BRIEF_ID`, `RUNEMARK_RUN_ID`, `RUNEMARK_PHASE`) nếu host truyền được. Với OpenCode V2, nơi MCP server chạy dùng chung theo project không có env theo session, adapter dùng cơ chế tương đương: OpenCode gửi session id của lượt gọi trong `params._meta["ai.opencode/sessionID"]`; MCP server chuyển thành header `x-runemark-host-session` tới Runemark server, server tra row `agent_sessions` đang live theo `session_id` để suy ra project, brief và active run. Scope từ env cũng được MCP server gửi qua các header `x-runemark-project-id`, `x-runemark-brief-id`, `x-runemark-run-id`, `x-runemark-phase` để server kiểm tra lại quan hệ project/brief/run. Mặc định không mở tool ngoài scope.
2. Không có binding scope (không có env hợp lệ, không có `_meta` session id, hoặc session không có trong `agent_sessions` hay đã hết lease): mọi tool MCP trả lỗi `binding_missing` với `kind=needs_user`, message nêu chạy `runemark open`. MCP server từ chối tại chỗ nếu thiếu cả env lẫn `_meta`; server trả `binding_missing` nếu header session không phân giải được.
3. Scope briefing: chỉ gọi được tool brief trong project/brief đã bind (`brief_create` khi chưa bind brief, `brief_get`/`brief_update`/`brief_submit` đúng brief đã bind, `brief_list` lọc theo project đã bind); không gọi `run_get`, `run_list`, `journal_*`, `verify_update`, `wrap_request`.
4. Scope run: `run_get`, `run_list`, `journal_*`, `verify_update`, `wrap_request` chỉ nhận đúng `briefId`/`runId` đã bind; input khác trả `binding_mismatch` với `kind=needs_user`, không đổi dữ liệu. `brief_get` chỉ đọc đúng brief đã bind; `verify_update` kiểm item thuộc brief đã bind; `brief_create` và `brief_submit` không mở trong scope run.
5. Mọi lỗi binding trả `code`, `kind`, `message` có next action, không lộ dữ liệu của run hoặc brief khác.
6. Agent không được cầm token để gọi HTTP API trực tiếp vòng qua MCP. Plugin dùng session capability tokenless; chỉ tiến trình MCP giữ MCP adapter token (`agent.token`, role `agent`) và `/api/tools/:name` chỉ nhận role này kèm binding scope; nếu host đặt token trong env hoặc filesystem mà shell agent đọc được, ghi rõ residual risk trong docs và eval.

### UC-6: Token human, MCP adapter token và session capability tách biệt

1. Tách ba lớp quyền:
   - **Human token** (`human.token`, role `human`): chỉ CLI human và panel dùng; không truyền vào host/shell agent.
   - **MCP adapter token** (`agent.token`, role `agent`): chỉ tiến trình `runemark mcp` đọc; server chỉ nhận token này cho `POST /api/tools/:name` (và các route adapter như doctor pointer check) và từ chối human token trên tool route. `runemark open` không đặt `RUNEMARK_TOKEN` vào env host.
   - **Session capability** (`agent_sessions.session_key` + host session id khớp + lease còn live): plugin dùng cho `runemark session attach`, `runemark context --key`, `runemark attach --run --key`. Các route `POST /api/sessions/attach`, `POST /api/sessions/context`, `POST /api/runs/:runId/attach` khi có `key` chấp nhận capability này tokenless (không cần Authorization header); thiếu, sai hoặc hết lease trả `session_invalid`/`session_expired`. Session key không phải actor token.
2. Server từ chối token human hoặc token sai vai cho thao tác human-only; adapter/MCP token không gọi được approve gate, chốt verify human, unlock hay `declareEmpty`. `/api/tools/:name` từ chối human token bằng `agent_only`.
3. CLI: lệnh human dùng human token; lệnh adapter (`pointer`, `context --run/--brief/--project`, `attach` không `--key`, `session attach`, `context --key`) không fallback sang `human.token` và chỉ dùng `RUNEMARK_TOKEN` env khi route yêu cầu actor token. `runemark mcp` đọc MCP adapter token; plugin không đọc token file và xóa `RUNEMARK_TOKEN` khỏi env CLI con. `runemark open` gọi reserve bằng human token nhưng không truyền token vào host.
4. Eval fixture cô lập: workspace/home eval không chứa `human.token`, `agent.token`, `runemark.db`, source repo runemark hay trace run khác; env sandbox không có token; CLI bridge không cấp token và chỉ cho phép `session attach`, `attach --key`, `context --key`. Agent trong bwrap không approve gate, chốt mục human hay wrap bằng CLI bridge hoặc HTTP thiếu token.
5. Ghi rõ giới hạn khi human và agent cùng một OS user: `human.token` và `agent.token` vẫn là file 0600 cùng user, nên agent shell ngoài sandbox đọc được nếu host không cách ly. Eval dùng bwrap và CLI bridge tokenless để chứng minh fixture không lộ; docs không tuyên bố cách ly tuyệt đối. Muốn chặn tuyệt đối cần sandbox/OS user riêng hoặc kênh credential host-only.

### UC-7: Đánh giá injected context và waste rating sau mỗi test

1. Adapter dựng injected context cho mỗi request thành ba phần có nhãn: `hard_rules`, `protocol`, `pointer`. `runemark context --json` trả `{ phase, parts: [{ label, source?, text, chars, tokens_est }], text, injected_tokens }`; protocol part có thêm `source` là đường dẫn protocol (`protocols/executing.md`, `protocols/resuming.md`, ...). Khi `RUNEMARK_EVAL_INJECTION_LOG` được đặt, plugin gọi `context --json` và ghi JSONL một dòng cho mỗi model call: `scenario`, `run`, `call`, `phase`, `parts` (label, source?, text, chars, tokens_est), `injected_tokens`; `scenario`/`run` lấy từ env `RUNEMARK_EVAL_SCENARIO`/`RUNEMARK_EVAL_RUN`. Không ghi token hay dữ liệu bí mật. `tokens_est = ceil(chars / 4)`, `injected_tokens` bằng tổng `tokens_est` các phần. Nếu host trả usage thật thì ghi thêm `input_tokens` riêng.
2. Eval tính cho từng run từ log trên, cộng qua các call trong session khi ghi tổng, và tổng hợp theo scenario, model:
   - `injected_tokens_first`, `injected_tokens_max`, `injected_tokens_total`.
   - `context_share = injected_tokens_max / context_window` hoặc `/ input_tokens` nếu có usage thật.
   - `duplicate_tokens`: tokens của các dòng trùng nhau giữa các phần injected trong cùng call, sau khi trim, gộp khoảng trắng và lowercase; giữ lần xuất hiện đầu, các lần sau tính là waste.
   - `off_phase_tokens`: tokens của protocol hoặc section không khớp phase hiện tại, ví dụ `resuming.md` khi không resume hoặc rule `done` trong phase `wrapping`.
   - `repeated_tokens`: tokens của phần ổn định (`hard_rules`, `protocol`) bị gửi lại nguyên văn ở các call sau trong cùng session thay vì chỉ gửi một lần hoặc gửi delta. Đo trên phần adapter thực sự thêm vào request; nếu host tự chèn lại stable section mỗi request thì tính vào đây.
   - `waste_tokens = duplicate_tokens + off_phase_tokens + repeated_tokens`.
   - `waste_rating = waste_tokens / max(1, injected_tokens_total)` trong khoảng 0..1 kèm phần trăm.
3. `eval/results/latest.json` thêm `injected` theo từng run và summary gồm `injected_tokens_max`, `waste_rating_mean`, `waste_rating_max`, `context_share_max`; report có thêm `thresholds` và `injected` tổng hợp toàn bộ run. Trace dir lưu `injected.jsonl` (gộp các run, mỗi dòng có scenario/run/call) cạnh trace stdout/stderr. Báo cáo ghi rõ host và model vì chi phí context có thể khác nhau. Baseline OpenCode hiện tại ở [injection-baseline.md](../evals/injection-baseline.md).
4. Ngưỡng cảnh báo mặc định: `injected_tokens` mỗi call không quá 1200 và `waste_rating` không quá 0.15; `context_window` mặc định 128000 để tính `context_share` khi không có `input_tokens`. Vượt ngưỡng thì report gắn `warn` kèm lý do ở run và summary, không tự đổi kết quả pass/fail hành vi. Env chỉnh được: `RUNEMARK_EVAL_MAX_INJECTED_TOKENS`, `RUNEMARK_EVAL_MAX_WASTE_RATING`, `RUNEMARK_EVAL_CONTEXT_WINDOW`.
5. Eval cấp session binding thật cho từng run: runner tạo row `agent_sessions` cho project/brief của scenario và truyền `RUNEMARK_SESSION_KEY`, `RUNEMARK_BRIEF_ID`, `RUNEMARK_PROJECT_ID`, `RUNEMARK_HOST` vào sandbox, không truyền token. Plugin env fallback dùng session capability; CLI bridge tokenless chỉ mở `session attach`, `attach --key`, `context --key`; MCP bridge giữ MCP adapter token ở host process. Nhờ vậy cả briefing và active run đều nhận injected context thật trong eval.
6. Không chấp nhận thay đổi auto-inject làm pass giữ nguyên nhưng `waste_rating` hoặc `injected_tokens_max` tăng quá ngưỡng so với baseline đã ghi. Khi rút gọn injection, chạy lại eval và giữ các scenario xanh.

### UC-8: Session reserve, attach, claim draft và lease

1. `POST /api/sessions/reserve` (human token): kiểm tra project và brief nếu có; nếu brief có session khác đang live thì trả `brief_busy`, `kind=needs_user` trừ khi yêu cầu `--takeover`. Với `--takeover`, các session live cũ trên brief bị đánh dấu hết hạn (hoặc xóa) trước khi tạo row mới và không resume session live đó. Không có session live: tìm resume target gần nhất theo `attached_at` từ `run_sessions` của brief và `agent_sessions` có `session_id` khác null; reuse row `agent_sessions` khớp `(host_ref, session_id)` hoặc tạo row mới với `session_id`/`host_ref` của target, cập nhật `attached_at`/`last_seen_at`; trả `session_key` và `resume: { sessionId, hostRef } | null`.
2. `runemark session attach --key <sessionKey> --session <host session id> --host-ref <host>` (session capability, tokenless): tìm row theo `session_key`; nếu thiếu, `session_id` khác row hoặc đã hết hạn trả `session_invalid`/`session_expired`; gắn `session_id`, cập nhật `last_seen_at`. Gọi lặp idempotent.
3. `runemark context --key <sessionKey> --session <host session id> [--run <runId>]` (session capability, tokenless): cập nhật `last_seen_at`; xác nhận `session_id` khớp; nếu row chưa có `brief_id` và project có draft brief chưa bị session live nào claim, tạo sau `attached_at` của row, server claim draft mới nhất một cách atomic vào `brief_id`. Nếu session đã có `brief_id` hoặc `--run` chỉ tới run hợp lệ thuộc brief, trả pointer tương ứng.
4. Draft brief được tạo bởi `brief_create` ban đầu chưa có `brief_id` trong session; nó được claim ở lần `context` kế tiếp. Nếu nhiều draft mới cùng lúc và claim không rõ ràng, session giữ trạng thái chưa có brief và pointer yêu cầu human hoặc lệnh chọn brief rõ ràng.
5. Session lease hết hạn thì không còn tính là live và có thể bị bỏ qua khi kiểm busy; row hết hạn được dọn khi reserve/attach/touch hoặc theo lần đọc options.
6. Sau khi host process con thoát, `runemark open` gọi `POST /api/sessions/release` bằng human token cho `session_key` vừa reserve để đánh dấu session không còn live ngay, không phải chờ hết lease. Nếu `runemark open` hoặc host bị kill đột ngột, lease TTL là lưới đỡ.
7. Chỉ host `opencode` có launcher trong bản này; resume target có `host_ref` khác `opencode` trả lỗi rõ trước khi spawn. Chọn host mới hoặc tạo session mới là option để sau trong [roadmap](../roadmap.md).

## Hợp đồng API / interface

- Env do `runemark open` đặt cho host: `RUNEMARK_URL`, `RUNEMARK_CLI`, `RUNEMARK_SKILL_DIR`, `RUNEMARK_PROJECT_ID`, `RUNEMARK_BRIEF_ID` khi có, `RUNEMARK_RUN_ID` khi có, `RUNEMARK_PHASE` (`briefing` hoặc `run`), `RUNEMARK_HOST`, `RUNEMARK_SESSION_KEY`. Không có `RUNEMARK_HUMAN_TOKEN` hay `RUNEMARK_TOKEN`.
- CLI:
  - `runemark session attach --key <sessionKey> --session <sessionId> --host-ref <host>`.
  - `runemark context --key <sessionKey> --session <sessionId> [--run <runId>]`: trả injected context đầy đủ cho session.
  - `runemark pointer --run <runId> | --brief <briefId> | --project <projectId>`: giữ cho gọi trực tiếp/debug; pointer run/brief/project theo UC-3.
  - `runemark attach --run <runId> --session <sessionId> --host-ref <host> --key <sessionKey>`: ghi `run_sessions` và journal attach/resume bằng session capability; không có `--key` thì dùng `RUNEMARK_TOKEN`.
  - `runemark open ...`: xem [open-selection.md](open-selection.md); reserve session trước khi spawn host.
  - `runemark doctor [--host <host>]`: kiểm core host-neutral; thêm check tích hợp host khi truyền `--host` (`opencode`).
- Server API:
  - `POST /api/sessions/reserve`: body `{ hostRef, projectId, briefId?, takeover? }`, human token; trả `{ sessionKey, session, resume: { sessionId, hostRef } | null }`.
  - `POST /api/sessions/attach`: body `{ key, sessionId, hostRef? }`, session capability tokenless; trả session row; `session_id` đã gắn khác giá trị gửi lên trả `session_invalid`.
  - `POST /api/sessions/context`: body `{ key, sessionId, runId? }`, session capability tokenless; cập nhật lease và trả pointer/context data (phase, changed, pointer, briefId, runId).
  - `POST /api/runs/:runId/attach`: body `{ sessionId, hostRef?, key? }`; có `key` thì xác thực session capability, không có thì dùng actor token và kiểm run thuộc brief đã bind.
  - `POST /api/tools/:name`: chỉ nhận MCP adapter token role `agent` kèm binding scope; human token trả `agent_only`.
  - `POST /api/sessions/release`: body `{ key }`, human token; giải phóng claim của session vừa thoát để mở lại cùng brief ngay mà không cần chờ lease.
  - `GET /api/projects/:projectId/open-options`: dùng bởi picker của `runemark open`; trả danh sách brief kèm `reviewState`, active run, session live đang giữ brief và `resume` target. Chi tiết thuộc [open-selection.md](open-selection.md).
- Binding OpenCode: `runemark open` tạo session mới qua `opencode api post /api/session` với `{ location: { directory } }`, ghi file `0600` `<bindingDir>/<encodeURIComponent(sessionId)>.json` chứa `url`, `cli`, `skillDir`, `sessionKey`, `hostRef`, `briefId`, `runId`, `projectId`, `eventLog` (không có `tokenFile` hay token), spawn `opencode --session <sessionId> --prompt <prompt>` trên server dùng chung, xóa binding sau khi host thoát. Plugin đọc binding file theo `sessionID` trong hook `prompt`/`context`, fallback env khi không có file; plugin không truyền token cho CLI con. `RUNEMARK_BINDING_DIR` đổi thư mục binding; mặc định `~/.local/share/runemark/bindings`. `eventLog` trỏ tới adapter event log chung; mặc định `<data dir>/adapter-events.jsonl`.
- Error mới: `brief_busy`, `session_invalid`, `session_expired` đều `kind=needs_user` với message nêu session/brief liên quan.
- MCP server kiểm binding scope từ env hoặc `_meta["ai.opencode/sessionID"]` trước khi gọi server; route `POST /api/tools/:name` nhận header scope/session và server enforce trước khi chạy tool. Lỗi binding dùng `code=binding_missing` hoặc `code=binding_mismatch`, `kind=needs_user`, message kèm next action.
- Host adapter inject hai phần vào system prompt hoặc instructions: phần tự nạp skill/protocol theo phase và Runemark context block từ pointer. Cả hai dựng lại mỗi model call và sau compaction/resume.
- Adapter ghi log injected context khi `RUNEMARK_EVAL_INJECTION_LOG` được đặt; eval đọc log này để tính các trường ở UC-7.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
| --- | --- | --- |
| `AC-1` | `runemark open` đặt đủ env theo UC-1 cho draft briefing, seed briefing và active run; không đặt `RUNEMARK_HUMAN_TOKEN`; adapter nhận được `RUNEMARK_RUN_ID` đúng khi có run và `RUNEMARK_SESSION_KEY` từ reserve | `bun test test/cli/open.test.ts` |
| `AC-2` | Session runemark tự inject hard rule của `SKILL.md` và protocol phase tương ứng vào system prompt/instructions trước mỗi model call; không phụ thuộc model gọi skill tool; nội dung được dựng lại sau compaction/resume | Test adapter OpenCode và test map phase |
| `AC-3` | Pointer briefing: project chưa có brief hiện hướng dẫn đọc repo/seed và `brief_create`; brief draft hiện `Review state: new`, `submitted` hoặc `changed`, với message đúng cho từng state và không có câu hard-code `brief_get`/`brief_update`/`brief_submit` cho mọi lượt | `bun test test/pointer.test.ts` và test adapter |
| `AC-4` | Pointer active run có `itemId`; `Open verify` tối đa 5 item ưu tiên agent rồi human, còn lại có `+N more`; item locked tách riêng; `Next` suy từ state và không lặp `brief_get`/`run_get` mỗi lượt | `bun test test/pointer.test.ts` |
| `AC-5` | Prompt hook attach session và run idempotent; mọi model call cập nhật lease; attach/context lỗi inject cảnh báo thay vì rỗng im lặng; session chưa attach không được coi là đã bind | Test adapter + test CLI `session attach`/`context`/`attach`/`pointer` |
| `AC-6` | MCP từ chối tool call khi thiếu binding scope, sai scope briefing hoặc sai brief/run so với scope run bằng `binding_missing`/`binding_mismatch`, `kind=needs_user`, không đổi dữ liệu | `bun test test/mcp/binding.test.ts` |
| `AC-7` | Eval fixture cô lập: không có `human.token`, `agent.token`, `runemark.db`, source repo runemark hoặc trace run khác trong tầm đọc của agent; agent shell không có token, CLI bridge chỉ cho `session attach`/`attach --key`/`context --key`; agent không approve gate hoặc chốt mục human qua CLI/HTTP trong eval; `/api/tools` chỉ nhận MCP adapter token kèm binding scope và từ chối human token; residual risk cùng OS user được ghi trong docs | `bun test test/security/token-boundary.test.ts`, `bun test test/eval/isolation.test.ts` và docs review |
| `AC-8` | Cập nhật `docs/architecture.md`, `docs/skills.md`, `docs/decisions.md`, `docs/brief-lifecycle.md` khi chốt cơ chế; giữ các index docs khớp | Review docs cùng commit |
| `AC-9` | Eval ghi log `injected.jsonl` và báo cáo có đủ `injected_tokens_*`, `context_share`, `duplicate_tokens`, `off_phase_tokens`, `repeated_tokens`, `waste_rating` cho từng run và summary; fixture kiểm công thức trên dữ liệu biết trước | Test eval + `bun test` |
| `AC-10` | Sau khi hiện thực adapter, baseline eval OpenCode có `waste_rating` từng scenario, cảnh báo khi vượt ngưỡng token hoặc waste, và so sánh trước/sau mỗi thay đổi injection | `bun eval/run.ts` + review report |
| `AC-11` | `POST /api/sessions/reserve` tạo `session_key`; `session attach` gắn `session_id` idempotent; `context` cập nhật `last_seen_at`; brief có session live khác trả `brief_busy`; `--takeover` giải phóng claim cũ; lease hết hạn hoặc `POST /api/sessions/release` thì session không còn live | `bun test test/session.test.ts` và `bun test test/store/schema.test.ts` |
| `AC-12` | Draft tạo bởi `brief_create` được claim atomic vào session ở lần `context` kế tiếp; claim thất bại hoặc mơ hồ thì pointer không bind brief và yêu cầu human chọn rõ; hai session không cùng giữ một brief live | `bun test test/session.test.ts` |
| `AC-13` | Pointer wrapping dùng dry-run wrap issues: không issue mới kêu gọi `wrap_request`; có `needs_user` hoặc locked thì kêu gọi human và không giục wrap; chỉ `self_fixable` thì yêu cầu bổ sung evidence; `journal_empty` thì hướng dẫn `journal_add` hoặc human `declareEmpty` | `bun test test/pointer.test.ts` |
| `AC-14` | `brief_submit` ghi `submitted_at`; `approveBrief` bảo đảm `submitted_at` khác null; sửa brief hoặc verify sau submit/duyệt làm review state thành `changed`; migration lên schema version 9 có `submitted_at` và bảng `agent_sessions` | `bun test test/state/brief-submit.test.ts` và `bun test test/store/migrations.test.ts` |
| `AC-15` | Brief có session cũ được resume trên host cũ bằng `--session` không kèm `--prompt`, session mới được tạo qua OpenCode API kèm `--prompt` và có binding file keyed theo session id, binding bị xóa khi host thoát, row `agent_sessions` được reuse không vi phạm unique, run mới ghi host cũ, và `--takeover` trên session live tạo session mới | `bun test test/session.test.ts` và `bun test test/cli/open.test.ts` |
| `AC-16` | Adapter ghi event attach/context vào `adapter-events.jsonl` không chứa token; `runemark doctor` core chạy không cần host và fail khi event cuối là attach/context error; `--host opencode` thêm check tích hợp OpenCode; host lạ báo lỗi | `bun test test/plugin-runtime.test.ts` và `bun test test/doctor.test.ts` |

## Câu hỏi mở

- Có cần lưu focus verify item mà agent đang làm để pointer chỉ đúng một item thay vì gợi ý item đầu tiên theo thứ tự ưu tiên không?
- `runemark pointer --project` khi không có session: trả trạng thái project rỗng hay yêu cầu session key; spec này chọn hướng không inject context khi không có session hợp lệ, giữ pointer project cho debug.
- Nên inject toàn bộ `SKILL.md` và protocol hay rút gọn thành block ngắn; bắt đầu bằng nội dung đầy đủ vì protocol hiện dưới 15 dòng, rồi dùng `waste_rating` sau baseline để quyết định.
- `repeated_tokens` đo theo text adapter thêm vào request hay theo delta thực tế của host; với host gửi lại system prompt mỗi lần gọi thì cần thống nhất cách ghi log để so sánh OpenCode và DSH.
- Có cần host guard hẹp cho briefing và phase `done` như backstop không; nếu có thì tách spec thử nghiệm riêng.
