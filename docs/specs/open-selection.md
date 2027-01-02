---
serve-purpose: Luật chọn project, chọn brief của `runemark open`, picker trước khi spawn host và việc agent không mở được run
status: implemented
decided-by: LeviathanST
decided-on: 2026-12-23
updated-on: 2026-12-31
related-docs:
  - docs/decisions.md
  - docs/architecture.md
  - docs/specs/state-machine.md
  - docs/specs/host-adapter-contract.md
  - docs/specs/store-schema.md
  - docs/skills.md
---

# Feature: `runemark open` chọn project, brief và mở run

## Mục tiêu

`runemark open` là đường human mở session làm việc với runemark từ terminal. Lệnh tự resolve project, hiện TUI picker các brief hiện có cùng `[+] New brief` trước khi spawn host, reserve session, mở lại session/host cũ nếu brief đã có, và gắn session vào brief/run để host adapter inject Runemark context block. Lệnh cũng là đường duy nhất để mở run cho agent. Chọn nhầm brief, để hai session cùng chạy một brief, hoặc để agent tự gọi `run_start` làm run chạy mà session không được attach và không có context block. TUI này chỉ phục vụ thao tác liên quan terminal; muốn monitor trạng thái, xem brief/run hoặc cần dashboard thì dùng panel web.

## Phạm vi

- Trong: resolve project theo `--project`, git remote/rootCommit, tên duy nhất, `local:<path>`; TUI picker brief + `[+] New brief` khi chạy TTY tương tác (có fallback readline cho non-TTY/test); cờ `--project`, `--brief`, `--takeover`, seed; reserve session trước khi spawn; mở lại session/host cũ đã lưu khi brief đã có; kiểm session live/busy; `startRun` chỉ nhận actor human; bỏ tool MCP `run_start` còn 11 tool; cập nhật README, RECIPE, docs/skills, skills/work/reference/tools.md.
- Ngoài: không thêm nút mở run trên panel; không đổi luật một brief tối đa một run chưa wrap (D26); không thêm option tạo session mới hoặc chọn host mới cho brief đã có session, hai option đó để [roadmap](../roadmap.md) làm sau; không đổi contract MCP tool khác; không thêm bảng/chức năng quản lý project trên panel; positional seed giữ nguyên cách tạo briefing.

## Mô hình dữ liệu

- Dùng `projects`, `briefs`, `runs` và `briefs.submitted_at` theo [store-schema.md](store-schema.md).
- Session claim/lease dùng bảng `agent_sessions` theo [host-adapter-contract.md](host-adapter-contract.md): `session_key`, `session_id` nullable, `host_ref`, `project_id`, `brief_id` nullable, `attached_at`, `last_seen_at`.
- Review state của draft brief suy từ `briefs.submitted_at` và `briefs.updated_at`:
  - `new`: `submitted_at` null.
  - `submitted`: `submitted_at` khác null và `updated_at <= submitted_at`.
  - `changed`: `submitted_at` khác null và `updated_at > submitted_at`.
- Một session là `live` nếu `last_seen_at >= now - lease_ttl`; brief là `busy` nếu có session live khác trỏ tới `brief_id` đó.
- Resume target của brief là session gần nhất theo `attached_at` trong hai nguồn: `agent_sessions` của brief có `session_id` khác null, và `run_sessions` của các run thuộc brief; `host_ref` lấy theo row, fallback `opencode` nếu rỗng. Nếu brief đã có session cũ, reserve trả `resume: { sessionId, hostRef }` và reuse row `agent_sessions` khớp `(host_ref, session_id)` nếu có, cập nhật `brief_id`, `attached_at`, `last_seen_at`; nếu chưa có row thì tạo row mới với `session_id` và `host_ref` của target.

## Luồng chính

### UC-1: Resolve project

Thứ tự ưu tiên:

1. Cờ `--project <id|name>`: khớp `id` trước; nếu không có id thì khớp `name`. Name trùng nhiều project trả `project_ambiguous` kèm danh sách id/name, không tự chọn. Không khớp trả `project_not_found`, không tạo project mới.
2. Git identity: lấy `origin` URL và root commit của repo chứa `cwd` (dùng git root, không dùng tên folder con). Khớp `projects.canonical_remote` hoặc alias; khớp `rootCommit` khi đổi remote hoặc transfer. Hỗ trợ mọi git remote URL, không whitelist theo tên host; tài liệu nêu rõ các platform đã kiểm gồm GitHub, GitLab, Codeberg, Forgejo/Gitea tự host và Bitbucket. SSH hay HTTPS đều là remote hợp lệ; khi không khớp exact URL, rootCommit vẫn nhận ra cùng repo.
3. Git repo không có `origin`: định danh `local:<realpath git root>` kèm rootCommit nếu có.
4. Không có git: định danh `local:<realpath cwd>`; rootCommit null.
5. Fallback theo tên: lấy basename của git root hoặc cwd; nếu đúng một project có name khớp thì dùng; nếu nhiều project trùng tên trả `project_ambiguous`; nếu không có thì coi như project mới.
6. Project mới được tạo khi bắt đầu seed/new brief, không tạo project rỗng chỉ vì người dùng mở rồi hủy picker. Name mặc định là basename của git root hoặc cwd.

### UC-2: `runemark open` tương tác có picker

Điều kiện hiện picker: stdout và stdin đều là TTY, không có `--brief` và không có positional seed.

1. Lệnh resolve project theo UC-1. Nếu project chưa tồn tại, chỉ có lựa chọn `[+] New brief`; chọn nó mới tạo project sau khi nhập seed.
2. Với project đã có, gọi `GET /api/projects/:projectId/open-options` bằng human token để lấy danh sách brief kèm `status`, `reviewState`, active run, resume target và session live đang giữ.
3. Picker TUI dùng OpenTUI (`@opentui/core`) với đúng palette panel mặc định `khung` (`src/tui-theme.ts`, đồng bộ với `setup`/`doctor`) render header RUNEMARK, project name, danh sách brief và `[+] New brief`, footer hướng dẫn. Thứ tự brief: active run, `ready`, draft `changed`, draft `submitted`, draft `new`; trong cùng nhóm mới cập nhật trước; cuối danh sách là `[+] New brief`. Mỗi dòng gồm slug, badge trạng thái có màu (draft `new`/`submitted`/`changed`, `ready`), meta `active run #<attempt>`, `resume <host> <sessionId8>` và `busy ...` nếu có. Brief `dropped` và `done` không hiện trong picker. Tối đa 10 dòng hiển thị, có cuộn theo lựa chọn.
4. Điều hướng TUI: `↑`/`↓` hoặc `k`/`j` di chuyển vòng qua các mục đang chọn được (bỏ qua mục disabled), `Enter` chọn, `q`/`Esc` hủy. Brief `busy` bị disabled khi không có `--takeover` và hiển thị dòng nhắc dùng `--takeover`. Với `--takeover`, mục busy chọn được và claim cũ bị đánh dấu hết hạn trước khi reserve session mới.
5. Chọn brief:
   - Brief `draft`: reserve session với `briefId`, spawn host bằng prompt briefing và `RUNEMARK_BRIEF_ID`.
   - Brief `ready` có run chưa wrap: reserve session với `briefId` và dùng run đó, đặt `RUNEMARK_RUN_ID`.
   - Brief `ready` không có run chưa wrap: tạo run mới bằng human token, reserve session với `briefId`, đặt `RUNEMARK_RUN_ID` của run mới.
   - Dòng `runemark: brief <slug> (<briefId>)` in ra trước khi spawn host.
6. Chọn `[+] New brief`: TUI chuyển sang màn nhập seed một dòng; `Enter` chấp nhận seed khác rỗng, `Esc` quay lại danh sách, `q`/Ctrl+C hủy. Seed rỗng báo lỗi và ở lại màn nhập. Seed rỗng hoặc cancel thì thoát 0, không tạo project/brief/session và không spawn host. Seed hợp lệ: tạo project nếu cần, reserve session với project và `briefId` null, spawn host bằng prompt seed.
7. Sau khi chọn xong lệnh reserve session qua `POST /api/sessions/reserve` bằng human token để lấy `session_key` trước khi spawn host, rồi truyền env theo host-adapter-contract.
8. Trước khi spawn host, renderer TUI phải destroy và chờ hoàn tất khôi phục terminal (`renderer.closed`) để OpenCode nhận lại TTY sạch. Khi không có TTY hoặc caller truyền `pickerIO` (test), dùng fallback readline hiện tại (`pickOption`/`promptLine`).

### UC-2b: Mở lại session và host cũ

1. Khi reserve session cho brief đã có session lưu trong `run_sessions` hoặc `agent_sessions`, server chọn resume target theo mô tả ở phần mô hình dữ liệu và trả `resume`. Row `agent_sessions` của session cũ được reuse nên `session_key` giữ nguyên và không vi phạm unique `(host_ref, session_id)`.
2. `runemark open` dùng `resume.hostRef` làm `RUNEMARK_HOST`, ghi binding file cho `resume.sessionId`, spawn host đó với session id cũ (`opencode --session <sessionId>`, không truyền `--prompt`) trên server dùng chung, và in `runemark: resuming session <sessionId> (host <hostRef>)`. Không gửi thêm prompt khi resume; context được plugin inject ở model call kế tiếp khi agent nhận context.
3. Brief chưa có session cũ (lần mở đầu, seed mới, hoặc draft chưa từng attach): lệnh tạo session OpenCode mới qua `opencode api post /api/session` với `location.directory` bằng `cwd`, ghi binding file cho session id đó, rồi spawn `opencode --session <sessionId> --prompt <prompt>`. Không dùng `--standalone`, không tạo server riêng cho từng session.
4. Brief có session live khác: không có `--takeover` thì trả `brief_busy`. Có `--takeover` thì claim cũ bị expire và tạo session mới (`resume` null) thay vì resume đè lên session đang chạy.
5. Draft briefing đã có session, brief `ready` chuyển từ briefing sang run, và active run đều resume session gần nhất của brief; run mới ghi `runs.host` bằng host đang dùng.
6. Bản này chỉ có launcher `opencode`; nếu host cũ không phải `opencode` thì lệnh báo lỗi rõ. Chọn host mới hoặc tạo session mới là option để sau trong roadmap.
7. Binding file nằm tại `RUNEMARK_BINDING_DIR` (mặc định `~/.local/share/runemark/bindings`), quyền 0600, tên `<encodeURIComponent(sessionId)>.json`; nội dung gồm `url`, `cli`, `skillDir`, `sessionKey`, `hostRef`, `briefId`, `runId`, `projectId`, `eventLog`; không chứa token hay đường dẫn token. Plugin đọc file theo `sessionID` và dùng session capability tokenless cho các route session, nên chạy được trong OpenCode server dùng chung; file bị xóa sau khi host thoát.

### UC-3: `runemark open` không tương tác hoặc có tham số trực tiếp

1. Có `--brief <slug|id>`: resolve project theo UC-1, tìm brief trong project khớp id hoặc slug. Không có brief khớp, brief `dropped` hoặc `done`: thoát mã khác 0, không spawn host. Brief đang busy bởi session live khác: trả `brief_busy` trừ khi `--takeover`. `--brief` cùng seed bị từ chối, thoát mã khác 0, không spawn host.
2. Có positional seed: bỏ qua picker, resolve/tạo project theo UC-1, reserve session với `briefId` null, spawn host bằng prompt seed. Seed không kết hợp `--brief`.
3. Không TTY, không `--brief`, không seed: giữ thứ tự chọn cũ: run chưa wrap, brief `ready` mới nhất, brief `draft` mới nhất. Nếu brief được chọn đang busy thì trả `brief_busy` trừ khi `--takeover`. Không có brief phù hợp: thoát mã khác 0 với message hiện tại. Không hiện picker.
4. Non-TTY có `--project` nhưng không `--brief`/seed: dùng lại luật chọn cũ trong project đã chọn.
5. Mọi nhánh có spawn host đều in `runemark: brief <slug> (<briefId>)` trước khi spawn host; nhánh seed/new brief không có brief id thì không in dòng brief hoặc in theo format seed hiện tại.

### UC-4: Agent không mở được run

1. `startRun` chỉ nhận actor `human`. Actor `agent` bị từ chối `code=human_only`, `kind=needs_user`, không tạo run và không ghi journal. Message nêu `runemark open --brief <briefId>` là đường mở run.
2. MCP không có tool `run_start`; `POST /api/tools/run_start` trả 404 `unknown tool`. Agent muốn có run thì nhờ human chạy `runemark open --brief <id>`.
3. `runemark run start` bằng human token vẫn tạo run như cũ. `runemark open` tạo run bằng human token.

## Hợp đồng API / interface

- CLI: `runemark open [--project <id|name>] [--brief <slug|id>] [--takeover] [seed]`.
  - `--brief` và seed loại trừ nhau. `--project` dùng được với mọi nhánh.
  - Lỗi in message ra stderr và thoát mã khác 0, không spawn host.
  - Dòng `runemark: brief <slug> (<briefId>)` in ra stdout trước khi host chạy khi brief đã được chọn.
  - Picker chỉ chạy khi TTY, không `--brief`, không seed. Hủy picker thoát 0, không spawn host.
- API mới: `GET /api/projects/:projectId/open-options` (human token) trả:
  `{ project: { id, name }, briefs: [{ id, slug, status, reviewState, activeRun: { id, attempt } | null, claim: { live: boolean, sessionId: string | null, hostRef: string, lastSeenAt: string } | null, resume: { sessionId, hostRef } | null }] }`, chỉ gồm brief chưa `dropped`/`done`.
- Session: `runemark open` gọi `POST /api/sessions/reserve` theo host-adapter-contract trước khi spawn; response gồm `{ sessionKey, session, resume: { sessionId, hostRef } | null }`; truyền `RUNEMARK_SESSION_KEY` cho host.
- `startRun(briefId, actor, meta?)`: `actor.kind === "human"` bắt buộc; sai trả `StateError` `code=human_only`, `kind=needs_user`, message nêu `runemark open --brief <briefId>`.
- MCP tool list có 11 tool, không có `run_start`. `POST /api/tools/run_start` trả 404 `unknown tool`.
- `POST /api/runs`: giữ route hiện tại; agent token gọi trả `human_only`.
- Lỗi mới: `project_not_found`, `project_ambiguous`, `brief_busy` đều `kind=needs_user`; cộng `session_invalid`/`session_expired` theo host-adapter-contract.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
| --- | --- | --- |
| `AC-1` | `runemark open --brief <slug>` với brief `draft` spawn host bằng prompt briefing, không tạo run, không đặt `RUNEMARK_RUN_ID`, stdout có `runemark: brief <slug> (<briefId>)` và env có `RUNEMARK_SESSION_KEY` từ reserve | `bun test test/cli/open.test.ts` |
| `AC-2` | `runemark open --brief <id>` với brief `ready` chưa có run tạo run `attempt=1` và spawn host với `RUNEMARK_RUN_ID` của run đó; gọi lại khi run chưa wrap dùng lại run cũ, không tạo attempt 2 | `bun test test/cli/open.test.ts` |
| `AC-3` | `--brief` không khớp brief, brief `dropped`, `done`, hoặc `--brief` cùng seed: thoát mã khác 0, message nêu lý do, host không được spawn | `bun test test/cli/open.test.ts` |
| `AC-4` | Không TTY, không `--brief`, không seed: thứ tự chọn là run chưa wrap, brief `ready` mới nhất, brief `draft` mới nhất; stdout in dòng brief trước khi host chạy; không có brief thì thoát lỗi | `bun test test/cli/open.test.ts` |
| `AC-5` | `startRun` với actor agent trả `human_only`, `kind=needs_user`, message nêu `runemark open --brief <id>`, không tạo run, không ghi journal; MCP list 11 tool không có `run_start`; `POST /api/runs` với agent token trả `human_only` | `bun test test/state/run-create.test.ts`, `bun test test/server/api.test.ts` và `bun test test/skills/lint.test.ts` |
| `AC-6` | Resolve project: `--project` id/name, name trùng trả `project_ambiguous`; git remote any host khớp canonical/alias; rootCommit khớp khi đổi remote; repo không remote dùng `local:<git-root>`; không git dùng `local:<cwd>`; fallback tên chỉ nhận khi duy nhất | `bun test test/cli/open-project.test.ts` |
| `AC-7` | `runemark open` trong TTY không `--brief`/seed gọi `open-options` và hiện TUI picker OpenTUI gồm brief active/ready/draft kèm review state, active run, resume, nhãn busy, `[+] New brief`; điều hướng bỏ qua mục disabled; chọn New brief mở ô seed inline rồi reserve/spawn; cancel không spawn; renderer được destroy trước khi spawn; fallback readline dùng khi non-TTY hoặc có `pickerIO` | `bun test test/open-picker-model.test.ts`, `bun test test/picker.test.ts`, test PTY thủ công |
| `AC-8` | Brief đang busy bởi session live khác bị từ chối `brief_busy` ở cả picker và `--brief`/non-TTY, không spawn host; `--takeover` cho phép mở và vô hiệu claim cũ | `bun test test/cli/open-picker.test.ts` |
| `AC-9` | `open-options` chỉ trả brief chưa dropped/done với review state đúng `new`/`submitted`/`changed`, active run và claim live; thứ tự active, ready, changed, submitted, new và mới cập nhật trước | `bun test test/server/api.test.ts` |
| `AC-10` | Brief có session cũ trong `agent_sessions` hoặc `run_sessions` được `runemark open` mở lại trên host cũ bằng `--session` (không kèm `--prompt`) và binding file; session mới được tạo qua API kèm `--prompt`, binding bị xóa khi host thoát; reserve trả `resume`, reuse row `agent_sessions` không lỗi unique; draft briefing, briefing sang run mới và active run đều resume; `--takeover` khi session live tạo session mới | `bun test test/session.test.ts` và `bun test test/cli/open.test.ts` |

## Câu hỏi mở

- Có cần hiện picker cả khi có `--project` nhưng không có `--brief`/seed không? Spec này giữ có.
- Có cần hỗ trợ nhiều git remote hoặc remote không tên `origin` không? Hiện chỉ dùng `origin`.
- Có cần nhớ lựa chọn project/brief gần nhất cho non-TTY không? Spec này giữ thứ tự cũ.
