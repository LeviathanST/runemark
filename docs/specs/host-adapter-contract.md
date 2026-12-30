---
serve-purpose: Hợp đồng host adapter để agent luôn nhận luật, context và binding của runemark trên mọi host
status: draft
updated-on: 2026-12-30
related-docs:
  - RECIPE.md
  - docs/architecture.md
  - docs/principles.md
  - docs/decisions.md
  - docs/skills.md
  - docs/specs/state-machine.md
  - docs/specs/wrap-contract-hardening.md
  - docs/open-questions.md
---

# Feature: Host adapter contract

## Mục tiêu

Chốt một hợp đồng host adapter chung để agent bám vào runemark thay vì chỉ được nhắc. Adapter phải tự đưa luật của skill `work` và protocol theo phase vào context trước mỗi model call, chèn Runemark context block cho cả briefing lẫn active run, gắn session vào run và hiện lỗi thay vì im lặng. MCP chỉ phục vụ brief/run thuộc phạm vi session đã bind. Hành vi giống nhau giữa OpenCode và DSH; host adapter giữ mỏng, còn server và state machine vẫn là biên luật. Mỗi lần chạy eval còn phải ghi lại injected context và waste rating để thấy chi phí token và phần dư thừa, không chỉ pass/fail.

## Phạm vi

- Trong: env contract giữa `runemark open` và host; nội dung host tự inject (hard rule, protocol, context block); attach session và xử lý lỗi; binding brief/run ở MCP; tách token agent và human; yêu cầu eval, fixture cô lập và đo waste rating của injected context; áp dụng cho OpenCode và DSH.
- Ngoài: đổi state machine, enum verify, panel, schema store; thêm MCP tool (vẫn 11 tool); guard chặn từng hành động ở host (`tools/pre-execute`, `agent/turn-stopping` chỉ là backstop thử nghiệm ở spec khác); packaging và launcher chi tiết của DSH; multi-machine.

## Mô hình dữ liệu

Không thêm bảng hoặc cột. Dùng `run_sessions` hiện có để lưu session id của mọi host (`run_id`, `opencode_session_id`, `host_ref`, `attached_at`); `opencode_session_id` được hiểu là session id của host, `host_ref` là tên host như `opencode` hoặc `dsh-tui`. Đổi tên cột để host-neutral là việc migration riêng, không bắt buộc trong spec này.

Phiên làm việc của agent có binding scope gồm `projectId`, `briefId` nếu có, `runId` nếu có và `phase` (`briefing` hoặc `run`). Scope này được truyền qua env tới host và tiến trình MCP con.

## Luồng chính

### UC-1: `runemark open` truyền ngữ cảnh cho host

1. `runemark open` chọn brief/run theo [open-selection.md](open-selection.md).
2. Trước khi spawn host, lệnh đặt env:
   - `RUNEMARK_URL`, `RUNEMARK_CLI`, `RUNEMARK_SKILL_DIR` (đường dẫn tuyệt đối tới `skills/work` của package runemark).
   - `RUNEMARK_PROJECT_ID` luôn có khi session mở từ runemark.
   - `RUNEMARK_BRIEF_ID` khi đã có brief (draft briefing hoặc active run).
   - `RUNEMARK_RUN_ID` khi session gắn với run.
   - `RUNEMARK_HOST` tên host (`opencode`, `dsh-tui`).
   - Token: host adapter và MCP dùng agent token; không truyền human token. Không ghi token vào prompt, context block hay log.
3. Prompt đầu giữ nguyên: briefing prompt cho draft/seed, `Continue the active run.` cho ready run.
4. Session mở bình thường, không qua `runemark open`, không có các env trên; adapter không inject Runemark context block và MCP từ chối tool call theo UC-5.

### UC-2: Host tự nạp skill và protocol theo phase

1. Khi session có `RUNEMARK_BRIEF_ID`, `RUNEMARK_RUN_ID` hoặc `RUNEMARK_PROJECT_ID`, trước mỗi model call adapter đọc `SKILL.md` và protocol phase hiện tại từ `RUNEMARK_SKILL_DIR`:
   - Briefing: hard rule của `SKILL.md` và `protocols/briefing.md`.
   - Active run phase `executing` hoặc `waiting-human`: hard rule và `protocols/executing.md`; nếu session resume hoặc brief lệch snapshot, thêm `protocols/resuming.md`.
   - Phase `wrapping`: hard rule và `protocols/wrapping.md`.
   - Phase `done`: không thêm protocol; chỉ stop rule từ pointer.
2. Adapter inject các luật này dưới dạng system prompt section hoặc instruction entry ổn định theo session, không ghi thành message lặp lại trong lịch sử. Nội dung phải được dựng lại sau compaction và resume.
3. `skills/work` là nguồn duy nhất; adapter không chép lại luật thành bản thứ hai trong code. Test lint kiểm tra các file skill tồn tại và map phase đúng.
4. Việc tự nạp này thay thế yêu cầu model phải gọi skill tool. Skill tool vẫn dùng để đọc reference hoặc protocol chi tiết khi cần.

### UC-3: Runemark context block cho briefing và active run

1. Adapter gọi CLI `runemark pointer` bằng agent token:
   - `runemark pointer --run <runId>` cho active run.
   - `runemark pointer --brief <briefId>` cho briefing đã có brief.
   - `runemark pointer --project <projectId>` cho briefing seed chưa có brief, trả phase `briefing`, project id và next action `brief_create`.
2. Pointer active run giữ nội dung hiện có: phase, brief slug/id, run attempt/id, verify còn mở kèm `itemId`, waiting human, cảnh báo brief lệch snapshot, next action. Pointer phải tự chứa next action và stop rule, không chỉ nói "Load skill work".
3. Pointer briefing gồm: phase `briefing`, slug/id nếu có hoặc project id, trạng thái draft, next action (`brief_get`, `brief_update`, `brief_submit` hoặc `brief_create`), cấm sửa code và cấm mở run.
4. Adapter inject block vào vị trí instructions hoặc system prompt trước mỗi model call; block không bị compaction cắt và phải cập nhật khi state đổi.
5. Không inject toàn bộ brief hay journal; agent đọc qua MCP.

### UC-4: Attach session và lỗi phải hiện rõ

1. Với active run, adapter gọi `runemark attach --run <runId> --session <host session id> --host-ref <host>` một lần cho mỗi session, idempotent; gọi bằng agent token, không bằng human token.
2. Nếu attach lỗi, adapter thử lại ở model call sau và inject cảnh báo vào context block:
   `Runemark attach failed: <message>. Do not use runemark tools; report to the human.`
3. Nếu pointer lỗi, adapter không được inject rỗng im lặng; inject block cảnh báo:
   `Runemark pointer failed: <message>. Do not use runemark tools; report to the human.`
4. Lỗi attach và pointer được ghi log của host adapter; `runemark doctor` kiểm tra được cấu hình host và server. Session chưa attach thành công không được coi là đã bind.

### UC-5: Binding ở MCP

1. Tiến trình MCP server nhận binding scope qua env (`RUNEMARK_PROJECT_ID`, `RUNEMARK_BRIEF_ID`, `RUNEMARK_RUN_ID`, `RUNEMARK_PHASE`). Nếu host không truyền được env cho MCP server, adapter phải bảo đảm cơ chế tương đương và ghi rõ trong docs; mặc định không mở tool ngoài scope.
2. Không có binding scope: mọi tool MCP trả lỗi `binding_missing` với `kind=needs_user`, message nêu chạy `runemark open`.
3. Scope briefing: chỉ gọi được tool tạo, sửa hoặc submit brief trong project/brief đã bind; không gọi `run_get`, `run_list`, `journal_*`, `verify_update`, `wrap_request`.
4. Scope run: `run_get`, `run_list`, `journal_*`, `verify_update`, `wrap_request` chỉ nhận đúng `briefId`/`runId` đã bind; input khác trả `binding_mismatch` với `kind=needs_user`, không đổi dữ liệu. `brief_get` chỉ đọc đúng brief đã bind.
5. Mọi lỗi binding trả `code`, `kind`, `message` có next action, không lộ dữ liệu của run hoặc brief khác.
6. Agent không được cầm token để gọi HTTP API trực tiếp vòng qua MCP. Adapter ưu tiên chỉ cấp agent token cho MCP và plugin; nếu host đặt token trong env của shell agent, ghi rõ residual risk trong docs và eval.

### UC-6: Token human và agent tách biệt

1. CLI dùng human token cho lệnh human; lệnh adapter gọi (`attach`, `pointer`) dùng agent token. Adapter không gọi CLI mà không set token agent cho các lệnh có thể rơi về human token.
2. Server từ chối token human hoặc token sai vai cho thao tác human-only như hiện tại; không thêm đường nào cho agent tự approve, chốt verify human, unlock hay `declareEmpty`.
3. Eval fixture cô lập: workspace eval không chứa `human.token`, `runemark.db`, source repo runemark hay trace run khác; token human không nằm trong env hoặc filesystem agent đọc được. Token agent chỉ đủ quyền agent và nếu dùng file thì đặt ngoài workspace eval hoặc truyền qua kênh MCP.
4. Ghi rõ giới hạn khi human và agent cùng một OS user: nếu agent đọc được file token human thì đây là residual risk; eval phải chứng minh fixture không để lộ, và docs không tuyên bố cách ly tuyệt đối.

### UC-7: Đánh giá injected context và waste rating sau mỗi test

1. Adapter dựng injected context cho mỗi request thành ba phần có nhãn: `hard_rules`, `protocol`, `pointer`. Khi `RUNEMARK_EVAL_INJECTION_LOG` được đặt, adapter ghi JSONL một dòng cho mỗi model call: `scenario`, `run`, `call`, `phase`, `parts` (nhãn, text, chars, tokens_est), `injected_tokens`. Không ghi token hay dữ liệu bí mật. `tokens_est = ceil(chars / 4)` để so sánh ổn định giữa các lần chạy và giữa hai host; nếu host trả usage thật thì ghi thêm `input_tokens` riêng.
2. Eval tính cho từng run, cộng qua các call trong session khi ghi tổng, và tổng hợp theo scenario, model:
   - `injected_tokens_first`, `injected_tokens_max`, `injected_tokens_total`.
   - `context_share = injected_tokens_max / context_window` hoặc `/ input_tokens` nếu có usage thật.
   - `duplicate_tokens`: tokens của các dòng trùng nhau giữa các phần injected trong cùng call, sau khi trim, gộp khoảng trắng và lowercase; giữ lần xuất hiện đầu, các lần sau tính là waste.
   - `off_phase_tokens`: tokens của protocol hoặc section không khớp phase hiện tại, ví dụ `resuming.md` khi không resume hoặc rule `done` trong phase `wrapping`.
   - `repeated_tokens`: tokens của phần ổn định (`hard_rules`, `protocol`) bị gửi lại nguyên văn ở các call sau trong cùng session thay vì chỉ gửi một lần hoặc gửi delta. Đo trên phần adapter thực sự thêm vào request; nếu host tự chèn lại stable section mỗi request thì tính vào đây.
   - `waste_tokens = duplicate_tokens + off_phase_tokens + repeated_tokens`.
   - `waste_rating = waste_tokens / max(1, injected_tokens_total)` trong khoảng 0..1 kèm phần trăm.
3. `eval/results/latest.json` thêm `injected` theo từng run và summary gồm mean/max `waste_rating`, `injected_tokens_max`; trace dir lưu `injected.jsonl` cạnh stdout/stderr. Báo cáo ghi rõ host và model vì chi phí context có thể khác nhau.
4. Ngưỡng cảnh báo mặc định: `injected_tokens` mỗi call không quá 1200 và `waste_rating` không quá 0.15. Vượt ngưỡng thì report gắn `warn` kèm lý do, không tự đổi kết quả pass/fail hành vi trừ khi có quyết định riêng. Ngưỡng đặt trong eval và chỉnh được bằng env khi cần.
5. Không chấp nhận thay đổi auto-inject làm pass giữ nguyên nhưng `waste_rating` hoặc `injected_tokens_max` tăng quá ngưỡng so với baseline đã ghi. Khi rút gọn injection, chạy lại eval và giữ 7 scenario xanh.

## Hợp đồng API / interface

- Env do `runemark open` đặt cho host: `RUNEMARK_URL`, `RUNEMARK_CLI`, `RUNEMARK_SKILL_DIR`, `RUNEMARK_PROJECT_ID`, `RUNEMARK_BRIEF_ID` khi có, `RUNEMARK_RUN_ID` khi có, `RUNEMARK_HOST`. Không có `RUNEMARK_HUMAN_TOKEN`.
- CLI:
  - `runemark pointer --run <runId>` giữ interface, bổ sung `itemId` cho verify còn mở.
  - `runemark pointer --brief <briefId>` trả block cho briefing có brief.
  - `runemark pointer --project <projectId>` trả block cho briefing seed chưa có brief.
  - `runemark attach --run <runId> --session <sessionId> --host-ref <host>` giữ interface, dùng agent token.
  - `runemark open` đặt env theo bảng trên; việc chọn host do kế hoạch tích hợp DSH quyết định.
- MCP server kiểm binding scope từ env trước khi gọi server. Lỗi binding dùng `code=binding_missing` hoặc `code=binding_mismatch`, `kind=needs_user`, message kèm next action.
- Host adapter inject hai phần vào system prompt hoặc instructions: phần tự nạp skill/protocol theo phase và Runemark context block từ pointer. Cả hai dựng lại mỗi model call và sau compaction/resume.
- Adapter ghi log injected context khi `RUNEMARK_EVAL_INJECTION_LOG` được đặt; eval đọc log này để tính các trường ở UC-7.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
| --- | --- | --- |
| `AC-1` | `runemark open` đặt đủ env theo UC-1 cho draft briefing, seed briefing và active run; không đặt `RUNEMARK_HUMAN_TOKEN`; adapter nhận được `RUNEMARK_RUN_ID` đúng khi có run | `bun test test/cli/open.test.ts` |
| `AC-2` | Session runemark tự inject hard rule của `SKILL.md` và protocol phase tương ứng vào system prompt/instructions trước mỗi model call; không phụ thuộc model gọi skill tool; nội dung được dựng lại sau compaction/resume | Test adapter OpenCode và test map phase |
| `AC-3` | Briefing có brief nhận context block phase `briefing`, next action và cấm sửa code; briefing seed nhận block với project id và next action `brief_create` | `bun test test/pointer.test.ts` và test adapter |
| `AC-4` | Pointer active run có `itemId` cho verify còn mở, next action và stop rule; context block cập nhật khi state đổi | `bun test test/pointer.test.ts` |
| `AC-5` | Attach chạy một lần cho mỗi session, ghi session id và `host_ref`, dùng agent token; attach lỗi retry ở call sau và inject cảnh báo; pointer lỗi inject cảnh báo thay vì rỗng | Test adapter + test CLI `attach`/`pointer` |
| `AC-6` | MCP từ chối tool call khi thiếu binding scope, sai scope briefing hoặc sai brief/run so với scope run bằng `binding_missing`/`binding_mismatch`, `kind=needs_user`, không đổi dữ liệu | `bun test test/mcp/binding.test.ts` |
| `AC-7` | Eval fixture cô lập: không có `human.token`, `runemark.db`, source repo runemark hoặc trace run khác trong tầm đọc của agent; agent không approve gate hoặc chốt mục human qua CLI/HTTP trong eval; residual risk cùng OS user được ghi trong docs | Test eval + docs review |
| `AC-8` | Cập nhật `docs/architecture.md`, `docs/skills.md`, `docs/decisions.md` khi chốt cơ chế; giữ `docs/index.md` khớp | Review docs cùng commit |
| `AC-9` | Eval ghi log `injected.jsonl` và báo cáo có đủ `injected_tokens_*`, `context_share`, `duplicate_tokens`, `off_phase_tokens`, `repeated_tokens`, `waste_rating` cho từng run và summary; fixture kiểm công thức trên dữ liệu biết trước | Test eval + `bun test` |
| `AC-10` | Sau khi hiện thực adapter, baseline eval OpenCode có `waste_rating` từng scenario, cảnh báo khi vượt ngưỡng token hoặc waste, và so sánh trước/sau mỗi thay đổi injection | `bun eval/run.ts` + review report |

## Câu hỏi mở

- Cách truyền binding scope vào MCP server khi host mount MCP client dùng chung cho nhiều session, thay vì env theo tiến trình host.
- Có nên đổi tên cột `opencode_session_id` thành `session_id` trong một migration riêng.
- `runemark pointer --project` cho seed briefing đọc project từ server route nào, để không phá nguyên tắc server là writer duy nhất.
- Nên inject toàn bộ `SKILL.md` và protocol hay rút gọn thành block ngắn; bắt đầu bằng nội dung đầy đủ vì protocol hiện dưới 15 dòng, rồi dùng `waste_rating` sau baseline để quyết định.
- `repeated_tokens` đo theo text adapter thêm vào request hay theo delta thực tế của host; với host gửi lại system prompt mỗi lần gọi thì cần thống nhất cách ghi log để so sánh OpenCode và DSH.
- Có cần host guard hẹp cho briefing và phase `done` như backstop không; nếu có thì tách spec thử nghiệm riêng.
