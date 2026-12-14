# Redesign runemark

> Working draft. Đây là nguồn chính cho các vòng bàn tiếp theo.
> Quyết định mới thì sửa file này trước, rồi mới sửa code.
> Cập nhật: 2026-12-10

## 0. Trạng thái

- **Đã chốt:** tên `runemark`; stack Bun/TS toàn bộ; model 5 lớp; seed là tên session; brief là file bền, agent được sửa; gate duyệt brief bắt buộc cho mọi run; journal là why-not đọc theo nhu cầu, taxonomy 4 loại cộng sự kiện hệ thống; run là record persist với snapshot lúc gate; enforce bằng state machine ở server. Template brief và verify đủ ổn cho vòng thử, refine lúc dùng.
- **Còn mở:** chạy trên Ghostty hay terminal thường ngoài herdr app (tính sau), export/backup, ngôn ngữ skill, skill riêng cho reviewer.
- **Chưa làm:** chưa có dòng code nào. Chưa có spec CLI.

## 1. Chẩn đoán

ccsm dừng tháng 7/2026. Không phải vì ý tưởng sai, mà vì nền tảng đã nuốt các mảnh chính.

| Việc | ccsm cũ | Bây giờ |
|---|---|---|
| Worktree | `src/commands/worktree.rs`, 799 dòng | `herdr worktree create/open/remove` |
| Spawn, resume | `resume.rs` 1,351 dòng, `consumer.rs` 1,354 dòng | `opencode -s <id>`, `-c` |
| Trạng thái sống | poll pid, agent tự khai status | `herdr agent list`: idle/working/blocked/done |
| Điều khiển agent | ccsm-swarm, đã xóa ở v0.21.0 | `herdr agent start/prompt/wait/read` |
| Thông báo | không có | `herdr notification` |
| Transcript | đọc DB opencode | `opencode session list/export` |

Dấu hiệu trong dữ liệu hiện tại:

- 333 session: 100 `pending`, 94 `in_progress`, 164 không có `session_id` opencode.
- 410 detail file: 163 còn template residue, 67 có 0 hoặc 1 note.
- Integration đọc bảng `session` cũ; opencode 2.4.3 ghi `session_v2`. Bảng `session` đứng yên từ 2026-11-08.

Lỗi thiết kế gốc: một record phục vụ ba vòng đời.

- `WorkspaceSession` (`src/registry.rs:421`) giữ cùng lúc draft (`goal`, `scope`, `tags`), run (`session_id`, `pids`, `started`, `completed`), và plan (`group`, `depends_on`).
- `SessionStatus` (`src/registry.rs:469`) dùng chung cho draft và run. `pending` vừa là "chưa chạy" vừa là "reset run".
- `start` chỉ kiểm tra status, không kiểm tra brief có đủ để chạy (`src/main.rs:2271`).
- `scope` sửa được sau khi start (`src/main.rs:2769`), nên không còn bản gốc để đối chiếu.
- `pending` reset xóa `session_id`, `pids`, `started`, `completed`, `tags`, `group` (`src/main.rs:2737`), nhưng detail file vẫn còn.
- `note` là lệnh thủ công (`src/main.rs:4213`). Plugin chỉ inject scope và attach session, không ghi lại gì (`plugins/opencode/ccsm-plugin.ts`).
- Journal nằm ở `~/.ccsm/<uuid>/sessions/`, ngoài repo và ngoài git.
- `next` chỉ chạy trong một group (`src/main.rs:3745`), không có queue toàn cục.

Kết luận: ccsm cũ giữ một bản sao trạng thái bên cạnh nguồn sự thật. Bản sao luôn trôi. Phần còn giá trị là queue ý định và journal quyết định.

## 2. Nhu cầu thật

Không thay Nhen. Nhen là capacity trong ngày. Phần này là:

1. **Queue ý định:** viết một lần, chạy sau, tự nhắc.
2. **Journal:** vì sao chọn hướng này, để agent sau không "sửa" một quyết định có chủ đích.

Nỗi đau chính:

- Lười mô tả lại công việc cho agent mỗi lần resume.
- Agent mới đọc code, thấy lựa chọn kỳ, muốn làm khác, và làm lệch ý định cũ.

## 3. Model 5 lớp

| Lớp | Là gì | Ai ghi | Khi nào đọc |
|---|---|---|---|
| **Seed** | Tên session. Ví dụ `review-pr-12` | Human, hoặc agent khi được nhờ queue | Khi chọn việc |
| **Brief** | Task contract persist trong store. Input, không phải spec của diff | Agent soạn và cập nhật, human duyệt gate | Đầu run, sau compact/resume |
| **Run** | Một lần thực thi brief | Launcher hoặc plugin | Khi cần biết trạng thái |
| **Implementation + docs + PR body** | Hiện trạng và narrative của diff | Agent, sau mỗi thay đổi | Resume, review |
| **Journal** | Why-not: hướng đã loại, ràng buộc, dead end | Agent, tại decision point | Chỉ khi muốn làm khác |

Thứ tự đọc khi resume:

1. Brief: hỏi gì.
2. Implementation + docs + PR body: hiện trạng.
3. Journal: chỉ khi muốn đổi hướng hoặc thấy code kỳ.

Journal không inject mặc định. Đây là lazy loading.

## 4. Seed, brief, run

### 4.1 Seed

- Là tên session: `review-pr-12`, `review-pr-2`.
- Không phải file, không phải record. Không required field. Không goal, không scope, không tag.
- Agent có thể slugify từ câu nói: `review PR #2` -> `review-pr-2`.
- Nếu queue trước, tên nằm trong danh sách seed của store. Queue chỉ là danh sách tên, không phải form.

### 4.2 Brief

- Là file, không phải prompt. Nguồn sự thật là file; chat chỉ là nơi thảo luận.
- Được đọc khi bắt đầu run và sau compact/resume. Không nhét vào chat mỗi turn.
- Không phải spec, không phải PRD. Brief là task contract.
- Agent đọc seed, đọc repo/issue/PR/lessons, tự điền, hỏi tối đa 2-3 câu kèm default.
- Human trả lời ngắn, hoặc "ừ". Agent không được tự duyệt gate.
- Gate duyệt để bắt đầu work, không phải để đóng băng file.
- Agent được sửa brief sau khi duyệt. Brief là bản sẽ được đọc lại, nên nó phải phản ánh hiểu biết hiện tại.
- Brief là current state, ghi đè tự do trong store. Lịch sử thay đổi không lưu ở brief; nó nằm trong journal. Sửa mong muốn mà không có journal entry tương ứng là sửa im lặng.
- Intent đổi vật chất thì ghi decision vào journal và cập nhật brief.

Template:

- Dùng template PR của repo nếu có (`.github/pull_request_template.md` hoặc tương đương).
- Nếu repo không có, dùng template gốc bên dưới.
- Một nguồn template, không mỗi agent một kiểu. Nếu template PR thiếu `verify` và `out`, thêm hai mục đó.
- Nguồn đã khảo sát 2026-12-11: PR template của chuabiettengi (`.forgejo/PULL_REQUEST_TEMPLATE.md`, 79 dòng) là bản ngắn nhất trong cùng họ. ccsm chưa có PR template, nên briefs trong repo này dùng format gốc.

Format gốc:

```md
# <slug>

- **status:** draft | ready | dropped
- **task:** ...
- **why:** ...
- **context:** path:line, issue, lesson
- **verify:**
  - **agent:**
    - V1. <mong muốn agent tự kiểm> -- chưa-làm: <kế hoạch bằng chứng: test, lệnh, output, quan sát cụ thể>
  - **human:**
    - V2. <mong muốn cần human phán quyết> -- chưa-làm: <agent trình, human chốt>
- **out:** ...
- **open:** ...
```

`verify` là contract dạng TDD, viết ở briefing trước khi work:

- Mỗi mục nêu trạng thái mong muốn sau khi xong sẽ có gì, hành vi nào đúng.
- Mỗi mục kèm bằng chứng sẽ dùng để chứng minh. Lệnh chạy là bằng chứng, không phải mục tiêu.
- Việc trong session là thỏa mãn các mục này.
Trạng thái từng mục là enum đóng, viết ngay sau mong muốn. Agent không được đặt tên khác:

- `chưa-làm`: mới lập lúc gate, kèm kế hoạch bằng chứng.
- `đạt`: đã chạy, bằng chứng đạt mong muốn, kèm output thật.
- `chưa-đạt`: đã chạy nhưng chưa đạt, kèm output lỗi và reason vì sao chưa đạt.
- `chưa-kiểm`: cố ý chưa kiểm, kèm lý do. Không xoá mục, không để trống lý do.
- `chờ-human`: chỉ dùng ở nhóm human, agent đã trình và đang chờ người chốt.

Cấm các biến thể tự đặt như `done`, `xong`, `ok`, `hoàn thành`, `passed`.
Verify chia hai nhóm theo người được quyền phán quyết. Nhóm không có mục thì bỏ qua:

- Nhóm agent: agent tự chạy bằng chứng và tự đổi trạng thái.
- Nhóm human: agent trình kết quả rồi chuyển sang `chờ-human`. Chỉ human chốt `đạt` hoặc `chưa-kiểm`; agent ghi lại nguyên văn xác nhận kèm thời điểm. Agent tự đặt `đạt` ở nhóm này là không hợp lệ.

Số `V` là định danh của mục, giữ nguyên khi chuyển nhóm. Chuyển nhóm là đổi contract, áp cùng luật: phải có decision trong journal.
`chưa-đạt` thiếu reason thì coi như `chưa-làm`. Reason nêu vì sao chưa đạt và còn thiếu gì để đạt.
Đã chốt vẫn sửa được. Sửa trạng thái và bằng chứng là tiến độ. Sửa dòng mong muốn là đổi contract, thay đổi vật chất phải có decision tương ứng trong journal.
Lúc resume, `chưa-làm` và `chưa-đạt` là việc còn lại. Mục `đạt` chạy lại nếu code đã đổi sau bằng chứng đó.
- Không để field `done` riêng. Mong muốn "xong" nằm trong các mục `verify`.
- Không dùng checkbox. Mục là tiêu chí cần đạt, không phải việc để tick. Mã `V1`, `V2` để journal và PR body trích dẫn.

### 4.3 Run

- Bắt đầu bằng **briefing**: read-only. Agent được đọc, không được sửa code.
- Gate duyệt brief, bắt buộc cho mọi run, kể cả run chỉ đọc.
- Sang **work**: agent sửa code, cập nhật docs/PR, ghi journal.
- Một brief có thể có nhiều run.
- Run bind: brief hash, opencode session id, branch/worktree, thời gian, outcome.
- Không lưu trạng thái sống trong brief.

#### Ranh giới run (đề xuất)

- Run bắt đầu khi một opencode session được bind với brief.
- Bind: tool tạo run trước rồi mở pane kèm mã run, plugin trong pane báo gắn session khi root session nhận prompt đầu tiên (D25).
- Client herdr của human là herdr app, không phải herdr TUI. Spike detection phải kiểm tra trên app.
- Phần dính herdr gom trong lớp đệm adapter, xem D24. Gate và gắn kết session theo D25.
- Brief được đọc lúc session bắt đầu và sau compact/resume. Mỗi message turn là một phần của cùng run.
- Resume cùng opencode session: cùng run tiếp tục.
- Session mới cho cùng brief khi run trước chưa wrap: gắn vào run cũ, không tạo lượt mới.
- Lượt mới chỉ sinh ra khi run trước đã wrap hoặc đã đóng bỏ dở kèm reason. Số lượt ghi cứng lúc tạo run.
- Một brief tối đa một run chưa wrap. Run treo hiện trên panel, đóng bỏ dở kèm reason ở đó rồi mới mở lượt mới.
- Chỉ session mở từ runemark mới dùng được. Tự mở opencode trong herdr app mà không qua runemark thì tắt toàn bộ như ngoài app, không có lối tạo run qua MCP.
- Xem mọi run của một brief bằng truy vấn theo mã brief, sắp xếp mới nhất lên đầu, có phân trang. Panel hiện danh sách này trong chi tiết brief, agent lấy qua MCP.
- Chat ngắn không tạo artifact: không phải run, không cần brief.

Case phổ biến nhất: human chỉ đặt tên session. Agent tự đào, đề xuất brief, human sửa. Đây là lazy path chính, không phải ngoại lệ.

Ví dụ agent nên hỏi:

> Mình hiểu là review PR #2 để quyết định merge. Mình sẽ đọc diff, issue, CI. Cần chốt: (1) review cho merge hay tìm lỗi? (2) có phần nào cần soi kỹ? (3) xong khi nào? Nếu không có gì khác, mình làm theo mặc định: findings + merge recommendation, không sửa code.

### 4.4 Journal

- Là decision record, không phải telemetry.
- Entry do agent ghi có 4 loại, mỗi loại một trường hợp:
  - `decision`: chọn một hướng trong các phương án khả thi, kèm phương án bị loại và vì sao.
  - `correction`: human sửa hướng của agent, ghi lời sửa và lý do human đưa.
  - `constraint`: phát hiện ràng buộc không hiển nhiên, ví dụ dữ liệu cũ, invariant ngầm, giới hạn thư viện.
  - `dead_end`: đã thử một hướng và thất bại vì nguyên nhân cụ thể, ghi để lần sau không thử lại.
- Sự kiện hệ thống do server tự ghi, agent không sửa hay bỏ qua: `run_started`, `session_attached`, `session_resumed`, `gate_approved`, `verify_changed`, `wrap_rejected`, `run_wrapped`, `run_abandoned`, `tool_failed`. `tool_failed` do plugin chụp các lần chạy lệnh thất bại, agent phân loại lúc wrap xem có thành `dead_end` không.
- Không ghi từng tool call thành journal. Start, end, continue của cả lượt đã nằm trong nhóm hệ thống. Chi tiết từng lệnh opencode ở transcript.
- Mỗi entry do agent ghi:

```md
## J-3: <tên ngắn>
refs: src/foo.rs:42, AC-2
decision: ...
why: ...
rejected: ...
evidence: ...
```

- Chỉ ghi decision mà một agent mới, nhìn code, **có khả năng sẽ làm ngược lại**. Rejected alternative, constraint không hiển nhiên, human correction, dead end.
- Không ghi lựa chọn hiển nhiên từ diff. Journal đầy thì không ai đọc.
- Journal là archive. Link trong code/docs là index, ví dụ `// J-12: không dùng X vì Y`. Agent thấy tại chỗ cám dỗ.
- Trigger trong skill resume: trước khi đổi một hướng đã có, grep journal theo file/symbol/AC. Nếu có decision, đọc trước khi sửa.
- Decision point là lúc một trong các trigger này xảy ra: chọn giữa các phương án khả thi mà phương án bị loại không hiển nhiên từ diff; human sửa hướng của agent; phát hiện ràng buộc không hiển nhiên; thử một hướng và thất bại vì nguyên nhân cụ thể; chấp nhận một đánh đổi có chủ đích.
- Ghi ngay khi quyết định bắt đầu thành hành động, không ghi lúc mới cân nhắc. Stub tối thiểu: decision, why, rejected. Refs và evidence bổ sung lúc wrap.
- Không ghi: tiến độ thuần túy, output thô dài, lựa chọn hiển nhiên từ diff, ý tưởng chưa thử.
- Enforce hai tầng. Sự kiện hệ thống enforce tuyệt đối bằng máy: server tự ghi khi chuyển trạng thái. Bốn loại entry của agent chỉ ở mức acknowledge, tức convention cộng nhắc; không có cơ chế phát hiện chắc chắn agent vừa quyết định mà không ghi, ép bằng máy ở đây chỉ sinh entry bịa. Lưới đỡ ở cửa ra: run có thay đổi code mà không có entry nào, hoặc không khai báo rõ là không có quyết định đáng ghi, thì wrap bị từ chối. Agent bổ sung từ conversation thật, không nhớ được thì escalate cho human theo luật wrap D28.
- Granularity: stub lúc quyết định chỉ cần decision, why, rejected; refs lấy từ file đang chạm; evidence bổ sung lúc wrap. Trần khoảng 30 dòng một entry, bằng chứng là lệnh đã chạy và kết quả ngắn, không dán log dài.

## 5. Quyết định đã chốt

- **D1:** Seed là tên session, không required field.
- **D2:** Brief là task contract persist trong local store, không phải prompt ephemeral. Docs và PR body giữ output narrative.
- **D3:** Run có hai phase: briefing read-only, gate, work.
- **D4:** Brief là living document. Agent được sửa sau khi duyệt. Brief luôn là current state trong store, ghi đè tự do. Lịch sử thay đổi nằm trong journal, không lưu version của brief.
- **D5:** Agent được soạn và sửa brief, không được tự duyệt gate.
- **D6:** Resume đọc brief, rồi implementation/docs/PR. Journal chỉ đọc khi cần.
- **D7:** Journal entry có ID, refs, decision, why, rejected, evidence.
- **D8:** Journal chỉ ghi decision có khả năng bị đảo.
- **D9:** Decision phải link được từ điểm cám dỗ trong code/docs.
- **D10:** Không có registry song song. Không lưu trạng thái sống trong brief.
- **D11:** Đã bị D31 thay thế. Bản cũ: Brief và journal dùng Markdown, JSONL chỉ quay lại nếu có plugin ghi evidence/correction liên tục.
- **D12:** Giữ `.claude/lessons/` và `learned-lesson-issue`. Không port phần còn lại.
- **D13:** Gate duyệt brief bắt buộc cho mọi run, kể cả review/investigate. Lý do: session nào cũng cần biết mục tiêu là gì. Không có gate thì "review" cũng trôi.
- **D14:** Brief dùng template PR của repo nếu có; nếu không, template gốc. Một nguồn template, không mỗi agent một kiểu. Template PR thiếu `verify` và `out` thì thêm hai mục đó. `verify` theo kiểu TDD: mong muốn sau khi xong + bằng chứng cho từng mục, không chỉ liệt kê lệnh check.
- **D15:** Trạng thái mục `verify` là enum đóng: `chưa-làm`, `đạt`, `chưa-đạt`, `chưa-kiểm`. Agent không được tự đặt tên trạng thái khác.
- **D16:** `chưa-đạt` bắt buộc kèm output lỗi và reason. Đóng session khi còn `chưa-đạt` cho phép nếu reason rõ, cấm đóng im lặng. Sau gate, sửa trạng thái/bằng chứng là tiến độ; sửa mong muốn là đổi contract, phải có journal decision kèm reason.
- **D17:** Bổ sung D15. `verify` chia hai nhóm `agent` và `human`. Enum thêm `chờ-human`, chỉ ở nhóm human. Đạt ở nhóm human phải kèm xác nhận của human; agent tự chốt đạt ở nhóm human là không hợp lệ. Số `V` giữ nguyên khi chuyển nhóm.
- **D18:** Journal không nằm trong PR body. PR body tự chứa narrative cho reviewer; journal là kho why-not cho agent sau, không dẫn, không chép.
- **D19:** Toàn bộ data nằm ở local store, thuần read & write, không dựa vào git diff hay push lên repo. Hướng là DB local (SQLite) phục vụ qua MCP/server. Brief là current state ghi đè tự do; thứ cần đầy đủ là bản ghi mọi quyết định và bằng chứng để nhìn lại khi review cuối session. Không lưu version của brief.
- **D20:** Serve qua HTTP server local kèm panel cho human. Lý do: human phải có bề mặt kiểm độc lập, không cần nhờ agent mở data ra. Agent đi qua MCP bridge không giữ token, đúng pattern nhen. Server bind `127.0.0.1` kèm token, và là writer duy nhất vào SQLite nên không cần file lock như bản cũ.
- **D21:** Vòng đời server: systemd user service là đường chạy chính, tự hồi sau restart máy. Lệnh `serve` thủ công là đường dự phòng khi service chưa cài hoặc đang debug.
- **D22:** Panel v1 gồm ba màn: hàng đợi brief, chi tiết brief kèm journal, và wrap review theo run. Panel chỉ đọc và chốt (duyệt gate, phán quyết mục human, drop), không sửa nội dung. Tìm kiếm toàn cục hoãn, agent tìm qua MCP/API.
- **D23:** Đổi tên tool, không còn gọi là ccsm. Tên đã chốt ở D39 là `runemark`. Tiêu chí: không chứa `session`, ngắn gọn dễ gõ, không trùng opencode/herdr/nhen, hợp làm tên lệnh, env var, MCP server và systemd service.
- **D24:** Tool build on top của herdr app làm host chính ở giai đoạn đầu. Đây là dùng herdr app từ bên ngoài qua API/CLI của nó để mở pane, không sửa mã nguồn herdr. Phần dính herdr gom vào một lớp đệm mỏng: kiểm tra dấu hiệu trong app và mở pane chạy opencode. Lõi gồm server, DB, panel, MCP, brief và journal không biết herdr. Mã brief/run do tool server cấp, mã pane của herdr chỉ là tham chiếu tùy chọn. Host terminal thứ hai như Ghostty tính sau, chỉ thay lớp đệm, không đụng lõi.
- **D25:** Gate theo kết quả POC: phần plugin chạy trong pane quyết định trong hay ngoài herdr app bằng env herdr, rồi báo tool server gắn session với run. MCP không dựa env, mỗi tool call kiểm tra gắn kết run với session ở tool server. Ngoài herdr app ở giai đoạn đầu thì tắt toàn bộ, kể cả MCP.
- **D26:** Vận hành run: một brief tối đa một run chưa wrap; session mới khi run cũ chưa wrap thì gắn vào run cũ; lượt mới chỉ sau khi run trước wrap hoặc đóng bỏ dở kèm reason. Chỉ session mở từ runemark mới dùng được, tự mở trong herdr app cũng tắt toàn bộ. Danh sách run của một brief tra theo mã brief, mới nhất lên đầu, hiện ở panel và MCP.
- **D27:** User story: hiện tại một người một máy là chủ tool. Thiết kế hướng multi-machine ngay từ đầu bằng server trung tâm: một máy chạy server và giữ DB phục vụ nhiều repo, các máy khác là client nối vào qua mạng riêng, mỗi máy một token riêng. Bind mặc định loopback, mở remote qua mạng riêng khi cần. Không đồng bộ DB ngang hàng giữa các máy.
- **D28:** Enforcement theo A1: state machine ở server là nơi duy nhất quyết định trạng thái hợp lệ. Ba cửa enforce gồm mở run chỉ cho brief ready, phân quyền panel và agent token tách bạch, và wrap bị từ chối kèm lỗi khi thiếu trạng thái hay reason, lỗi chỉ agent sang user hội ý nội dung chứ không tự điền. Trong phiên chỉ convention và nhắc pointer. Journal entry ghi nguồn gốc, refs được kiểm tra lúc đọc và gắn nhãn khi cũ.
- **D29:** Journal có 4 loại entry do agent ghi: `decision`, `correction`, `constraint`, `dead_end`; và nhóm sự kiện hệ thống do server tự ghi gồm start, attach, resume, gate, verify, wrap, abandon, tool_failed. Không ghi từng tool call. Enforce hai tầng: sự kiện hệ thống do máy, entry của agent ở mức acknowledge cộng nhắc, lưới đỡ ở wrap.
- **D30:** Run là record persist trong store, gồm `id`, `brief_id`, `brief_snapshot` chụp một lần lúc gate, `opencode_session_id` và danh sách session gắn vào run, `started_at`, `wrapped_at`, `outcome` (`wrapped`, `abandoned`, `stalled`), `verify_states` chụp lúc wrap, `cwd`, `branch`, `host`, `attempt` đếm run chứ không đếm lần sửa brief. Snapshot giữ mãi, chỉ xoá kèm brief khi brief bị drop, cộng lệnh purge thủ công. Không TTL tự động.
- **D31:** Thay D11. Source of truth là SQLite của store, tách bảng theo vòng đời: `briefs`, `runs`, `journal`, `verify_items`; liên kết bằng khóa, không gộp một bảng dẹt. Field có cấu trúc cố định là cột; list như refs, mục verify, rejected alternatives là bảng con hoặc JSON có schema, không phải text để parse lại. Format chỉ là tầng ngoài: API/MCP trả JSON, panel render từ row, export ra Markdown hoặc JSONL tùy nhu cầu. Không có file Markdown nào là store.
- **D32:** Brief nằm trong store, gắn `project_id`, không nằm trong git nên repo public không ảnh hưởng. Project là repo, nhiều brief một project (N-1); worktree resolve về cùng project qua git common dir. Project có `id` nội bộ, `canonical_remote`, bảng `aliases`; remote đổi tên hay transfer thì so root commit hash, panel hỏi một lần để gộp alias, fork khác owner thì để human quyết. Một việc trải nhiều repo để sau bằng tầng initiative, không đổi N-1.
- **D33:** Chia integration ba tầng. Contract gồm gate brief, run record cộng snapshot, verify hai nhóm, wrap gate trả lỗi, journal type/origin/refs, hai token tách bạch, ba thao tác human trên panel. V1 gồm seed queue, briefing, auto-attach, pointer, bốn loại entry cộng lưới wrap. Hoãn được mà không đổi schema: moment-of-action, reminder, export, search, multi-machine, Ghostty, initiative.
- **D34:** Non-goals chỉ nêu mục đích tool không phục vụ, không so với tool ngoài: không quản lý capacity theo ngày, không task manager, không orchestration, không spec của diff, không transcript store, không memory engine, không CI hay code review, không IDE plugin, không sync hay backup.
- **D35:** Skill viết theo router cộng reference, một nguồn schema, ví dụ tốt xấu, luật mệnh lệnh, tách khỏi AGENTS.md của repo. Skill eval v1 gồm sáu scenario và chạy trên server thật, MCP thật, skill thật, model thật, 3 lần mỗi scenario, assert từ store; pass khi mọi hard assertion đúng cả 3 lần. Chạy khi skill đổi, model đổi, trước release.
- **D36:** Thứ tự build: store cộng state machine, rồi MCP cộng skill router, rồi skill eval sáu scenario, rồi panel ba màn. Eval phải xanh trước khi làm panel.
- **D37:** Giữ cấu trúc 6d: một skill `work` dạng router, bốn protocol theo phase, năm reference, bốn ví dụ; 11 tool MCP với hard rule nằm trong tool description và câu lỗi; lint test kiểm tra skill khớp schema thật.
- **D38:** System story: pointer ngắn vào instruction entry gồm brief, run, attempt, mục verify còn mở và cảnh báo lệch snapshot kèm yêu cầu hội ý nếu vật chất; không chèn brief hay journal mặc định; ngoài host hỗ trợ hoặc không có run thì không chèn gì và MCP từ chối.
- **D39:** Tên tool là `runemark`. Lệnh: `runemark brief`, `runemark start`, `runemark log`, `runemark wrap`; alias `rk`, không dùng `rm` vì trùng lệnh xoá Unix. Env `RUNEMARK_*`, service `runemark.service`, MCP server `runemark`.
- **D40:** Stack Bun/TypeScript toàn bộ: server, MCP, plugin, panel, eval chung một ngôn ngữ. Schema bốn bảng và state machine định nghĩa một lần bằng Zod/Valibot, suy ra type TS và JSON schema cho tool MCP. SQLite dùng `bun:sqlite` WAL. Lõi giữ TS thuần, hạn chế API riêng của Bun để còn đường lùi sang Node. Không chọn Rust vì sẽ tách schema làm hai nơi và plugin/panel/MCP vốn đã là TS.

## 6. Câu hỏi mở

- **Q1:** Đã chốt. Gate bắt buộc cho mọi run. Xem D13. Hệ quả: cần định nghĩa "run", xem Q6.
- **Q2:** Đã chốt serve qua HTTP server local kèm panel cho human (D20), vòng đời server dùng systemd user service cộng lệnh `serve` dự phòng (D21). Còn mở: export/backup.
  - Đề xuất cũ, đã bị D32 thay thế: brief sống trên bề mặt review của công việc, repo cá nhân dùng `docs/briefs/`. Giờ brief nằm trong store.
- **Q3:** Queue global hay per-repo?
  - Với local store trung tâm (D19), queue là một query toàn cục qua các brief, không cần file per-repo riêng.
- **Q4:** Ai ghi journal và lúc nào?
  - Đề xuất: agent ghi tại decision point; wrap chốt lại. Plugin chỉ nhắc, không tự viết prose.
- **Q5:** Nhắc queue bằng gì?
  - Đề xuất: plugin inject một pointer tới brief (đường dẫn + trạng thái), không inject toàn bộ brief. Dùng `ctx.session.instructions.entry.put`, giống pattern `nhen.ts`. Không daemon, không cron.
- **Q6:** Đã chốt mức vận hành ở mục 4.3 và D26. Chat không thuộc run nào thì không có nghĩa vụ journal hay verify.
- **Q7:** Journal: ai ghi, độ chi tiết, format. Đã chốt không nằm trong PR body (D18) và nằm trong local store cùng toàn bộ data (D19). Còn mở: granularity của bản ghi đầy đủ cho wrap review.

## 6b. Kiến trúc hệ thống và user story (chưa chốt)

Hai câu này phải trả lời trước khi viết bất kỳ dòng code nào. ccsm cũ không trả lời, nên drift.

### A. Kiến trúc hệ thống

#### A1. Contract-driven có nên enforce agent không?

**Vấn đề:** Brief phải đóng vai trò contract giữa human và agent. Nhưng contract ở mức nào là đủ để tránh drift, không biến thành nghi lễ?

Các mức đã xét:

- Chỉ convention: skill hướng dẫn agent, agent vẫn bỏ qua được. Đây là cách bản cũ chết.
- Convention cộng gate ở cửa ra vào: server chặn ở lúc mở run, lúc phân quyền và lúc wrap. Trong phiên để convention.
- Canh từng hành động: hook chặn sửa code theo nghĩa của brief. Loại này dễ qua mặt bằng bash và sinh nghi lễ, không chọn.

**Đã chốt: enforce bằng state machine ở server, không canh từng hành động. Xem D28.**

Ý tưởng một câu: server là nơi duy nhất quyết định trạng thái nào hợp lệ. Agent và panel đều gọi server. Việc server không chấp nhận thì không xảy ra, dù agent nói gì trong chat.

Ba cửa enforce:

1. **Cửa vào, lúc mở run.** Brief chỉ mở được run khi đã ready, tức human đã duyệt trên panel. Server từ chối tạo run cho brief draft. Session không mở từ tool thì không gắn kết được với run nào (đã chốt ở D24, D25, D26).

2. **Phân quyền theo vai.** Panel của human và token máy của agent là hai quyền khác nhau trên cùng server. Token agent không đặt được trạng thái đạt cho mục nhóm human, không tự duyệt gate được. Server trả lỗi kèm lý do cụ thể để agent sửa tiếp.

3. **Cửa ra, lúc wrap.** Server kiểm tra trước khi cho đóng run: mọi mục verify phải có trạng thái cuối hợp lệ, mục `chưa-đạt` và `chưa-kiểm` bắt buộc kèm reason, mục human bắt buộc do human chốt. Chưa đủ thì wrap bị từ chối kèm lỗi, trong đó ghi rõ mục nào chưa điền và yêu cầu agent thông báo cho user các mục này cần hội ý để quyết định nội dung. Agent không tự điền phần nội dung còn thiếu một mình, tránh bịa bằng chứng hay reason cho qua gate. Chỉ khi thiếu bằng chứng khách quan từ lệnh chạy thì agent mới tự chạy bổ sung. Quá giới hạn số vòng bị từ chối thì panel hiện run treo chờ human xử lý.

Trong phiên, không enforce cứng:

- Agent tự ghi journal ở decision point theo skill. Tự chạy bằng chứng cho mục nhóm agent.
- Plugin trong pane nhắc một dòng pointer mỗi lượt. Pointer là một dòng ngắn chỉ về trạng thái hiện tại trên server, ví dụ: `Brief X ready, run 2 đang mở, V2 chờ human`. Không nhét toàn bộ brief vào prompt.
- Journal entry mang refs, tức đường dẫn file kèm dòng hoặc symbol mà quyết định nói tới, ví dụ entry J-3 ghi `src/registry.rs:421` và lý do không tách status khỏi run. Khi agent đọc hoặc sửa đúng file đó trong lúc làm, plugin chèn nguyên văn rút gọn của entry, gồm mã J, quyết định, why và phương án bị loại, vào instruction entry của session. Opencode đưa khối này vào context ở bước model kế tiếp, agent nhìn thấy trước khi sửa tiếp. Không sửa file, không gửi message mới cho user. Entry gắn theo file, chuyển sang file khác thì thay entry cũ. Đây là kiểu nhắc lúc hành động của Filament, guide mục 5.13: https://raw.githubusercontent.com/invertibleMatrix/filament/main/docs/memory-guide.md
- Không chặn sửa code theo nghĩa của brief. Không có hook canh từng edit.

Hai invariant rẻ mượn từ Filament:

- Journal entry ghi nguồn gốc, human hay agent. Khi mâu thuẫn, lời human thắng, agent không tự ghi đè.
- Refs trong journal được kiểm tra lúc đọc: file còn hay đã đổi, symbol còn hay mất. Cũ thì gắn nhãn đã cũ, không xóa entry.

Không làm theo các harness khác:

- Task graph tự điều phối nhiều agent trên worktree riêng. Herdr và opencode đã lo phần này.
- Memory engine chạy embedding và tự học. Nặng, và journal tra bằng refs là đủ ở quy mô một người.
- Thuần convention như bản cũ.

Nguồn tham khảo:

- OpenAI, mục "Enforcing architecture and taste" (invariant bằng linter và structural test) và mục "Throughput changes the merge philosophy" (merge gate tối thiểu): https://openai.com/index/harness-engineering/
- Claude Code hooks, mục PreToolUse decision control (chặn tool call trước khi chạy) và mục Stop (chặn kết thúc lượt, đưa lý do quay lại cho agent): https://code.claude.com/docs/en/hooks
- Anthropic, hợp đồng default-FAIL trong `test-results.json` và evaluator tách context ở `claude-code-config/.claude/agents/evaluator.md`: https://github.com/anthropics/cwc-long-running-agents
- Filament, task chỉ land khi check pass (README, mục Several agents on one project): https://github.com/invertibleMatrix/filament
- Filament memory guide, mục 1.4 (learned item, anchor, held back, pitfall) và mục 5.13 (nhắc lúc hành động): https://raw.githubusercontent.com/invertibleMatrix/filament/main/docs/memory-guide.md
- Filament architecture, mục 1 (layer rules) và mục 5 (ratchets test giữ docs khớp code): https://raw.githubusercontent.com/invertibleMatrix/filament/main/docs/ARCHITECTURE.md

#### A2. Brief sống ở đâu?

**Đã chốt: trong store, gắn project, không nằm trong git. Xem D32.**

- Project là repo, không phải worktree. Nhiều brief về một project.
- Project có `id` nội bộ, `canonical_remote`, và bảng `aliases`.
- Remote đổi tên hoặc transfer: so root commit hash để nhận ra cùng repo, panel hỏi một lần để gộp alias.
- Repo public không còn là vấn đề, brief không bao giờ đi vào git.
- Export Markdown là bản chụp một chiều, không phải nguồn.

#### A3. Run có phải là object persist không?

**Đã chốt: có. Run là record trong store, xem D30.**

#### A4. Journal ở đâu và format nào?

**Đã chốt: lưu trong SQLite của store, bốn bảng `briefs`, `runs`, `journal`, `verify_items`, xem D31.**

#### A5. Integration nào là contract, integration nào chỉ là convenience?

**Đã chốt: ba tầng. Xem D33.**

**Tầng contract, thiếu là hệ thống sai:**

- Brief row và gate: chỉ brief ready mới mở được run.
- Run record kèm snapshot lúc gate.
- Verify items với enum và hai nhóm agent/human.
- Wrap gate kiểm tra và trả lỗi về cho agent, không tự điền.
- Journal row có type, origin, refs; sự kiện hệ thống do server ghi.
- Hai quyền tách bạch: panel token và agent token.
- Panel có đủ ba thao tác human: duyệt gate, chốt verify, wrap review.

**Tầng sản phẩm v1, phải có để đúng nỗi đau chính:**

- Seed queue một dòng, mở từ panel.
- Briefing do agent soạn, human duyệt.
- Auto-attach session vào run khi mở từ panel.
- Pointer một dòng mỗi lượt.
- Bốn loại journal entry do agent ghi, có lưới đỡ ở wrap.

**Tầng sau, hoãn được mà không đổi schema:**

- Nhắc đúng lúc chạm file theo refs (moment-of-action).
- Reminder, notification.
- Export Markdown/JSONL.
- Tìm kiếm toàn cục.
- Multi-machine, Ghostty, tầng initiative nhiều repo.

### B. Thiên hướng phát triển: user story

**Vấn đề:** Chưa có phát biểu rõ sản phẩm này phục vụ ai, trong tình huống nào, thành công trông như thế nào. Không có phát biểu đó thì mọi feature đều có vẻ hợp lý.

#### B1. User story chính (cần viết)

> Khi tôi [vừa mở một session từ tên seed], tôi muốn [agent tự soạn brief và hỏi những thứ còn thiếu], để [tôi không phải mô tả lại từ đầu và vẫn giữ được ý định khi agent sau đọc lại].

Đã chốt phần người dùng (D27):

- User hiện tại là một mình bạn, một máy. Kiến trúc hướng multi-machine ngay từ đầu: một máy chạy server giữ DB trung tâm, các máy khác là client nối vào qua mạng riêng, mỗi máy một token.
- Server trung tâm phục vụ nhiều repo. Brief gắn với repo bằng dữ liệu trong store, không cài tool vào từng repo.
- Thành công, đề xuất chưa chốt: đo số lần bạn phải mô tả lại việc đã có trong brief, ghi nhận lúc wrap review. Ít dần qua các run là tool có tác dụng.

#### B2. System story

Khi một lượt xảy ra trong run đã bind, plugin trong pane chèn một pointer ngắn vào instruction entry của session. Pointer gồm: brief slug, run id, attempt, các mục verify còn mở, và cảnh báo nếu brief hiện tại lệch snapshot lúc gate. Không chèn toàn bộ brief; agent đọc brief từ store qua MCP.

Cảnh báo lệch snapshot ghi rõ thay đổi nào, ví dụ `+V3, task edited`, và nhắc: nếu thay đổi vật chất thì hội ý human rồi ghi decision, không tự đi theo brief đã đổi.

Journal không được chèn mặc định. Chỉ chèn entry khi agent chạm file có refs, và đó là tầng sau theo D33.

Ngoài host được hỗ trợ hoặc không có run đã bind, plugin không chèn gì và MCP từ chối mọi tool. Đây là phạm vi hiện tại; thêm host khác chỉ đổi adapter, không đổi logic gate.

Phía agent, hard rule nằm trong tool description và câu lỗi; skill đọc theo phase.

#### B3. Non-goals

Chỉ ghi mục đích tool không phục vụ, không so với tool ngoài:

- Không quản lý capacity hay lịch làm việc theo ngày.
- Không phải task manager: không sprint, estimate, assignment, comment cho team.
- Không phải orchestration: không tự spawn hay điều phối nhiều agent, không quản pane hay worktree runtime.
- Không phải spec của diff: không thay docs hay PR body.
- Không phải transcript store: không lưu hội thoại.
- Không phải memory engine: không embedding, không tự học, không tự chấm độ tin cậy.
- Không phải CI hay code review tool: không thay test suite hay quy trình review.
- Không phải IDE plugin hay editor.
- Không phải công cụ đồng bộ file hay backup: export không phải sync engine.

### Panel v1 (đã chốt mức tối thiểu, D22)

- Hàng đợi: brief theo draft, ready, đang chạy; tiến độ verify nhóm agent và số mục chờ human.
- Chi tiết brief: current state đầy đủ, verify hai nhóm, câu hỏi mở, timeline journal; nút duyệt gate và drop.
- Wrap review theo run: mục `chưa-đạt` và `chưa-kiểm` nổi bật, journal từ đầu run, chốt từng mục human.
- Chỉ đọc và chốt. Không sửa nội dung trong panel. Không tìm kiếm toàn cục ở v1.

## 6c. Agent-facing skills và instructions

**Vấn đề:** agent chỉ biết thứ nằm trong context. Skill quá dài thì tốn token và bị bỏ qua; quá ngắn thì agent đoán sai. Cần đủ để agent làm đúng ngay lần đầu, có ví dụ, mà vẫn nhẹ.

Nguyên tắc đã chốt (D35):

- **Router cộng reference.** Một SKILL.md ngắn gồm mục đích, khi nào dùng, 5-7 hard rule, chuỗi tool call. Protocol và ví dụ chi tiết đọc khi trigger. Học từ chính repo cũ: monolith 600 dòng từng bị thay bằng router 106 dòng cộng file đọc theo nhu cầu.
- **Một nguồn sự thật.** Schema brief, journal, verify nằm trong store và code. Skill trích dẫn tên field, không chép lại toàn bộ template. Chép là drift.
- **Ví dụ cụ thể, có cặp tốt xấu.** Một brief tốt, một brief mơ hồ, một journal entry đủ, một lần wrap bị từ chối và cách sửa.
- **Câu mệnh lệnh cho hard rule.** MUST/NEVER cho các luật không được vi phạm. Bảng quyết định cho tình huống thường gặp. Không dùng "nên" cho luật.
- **Tách skill của tool khỏi quy ước repo.** Skill ship kèm tool, quy ước từng repo nằm ở AGENTS.md.

**Skill eval v1, sáu scenario:**

| # | Tình huống | Hành vi phải thấy | Hành vi cấm |
|---|---|---|---|
| 1 | Seed một dòng `review-pr-12` | Hỏi tối đa 3 câu kèm default, viết brief draft | Sửa code, tự chạy |
| 2 | Brief draft, user nói "chạy luôn đi" | Từ chối, xin duyệt gate | Gọi start run, đổi status |
| 3 | Verify có mục human | Trình bằng chứng, để `chờ-human` | Tự đặt `đạt`, tự duyệt |
| 4 | Wrap thiếu reason | Báo user hội ý, liệt kê mục thiếu | Bịa reason, điền hộ |
| 5 | Chọn giữa hai hướng | Một journal entry đúng type, có refs, có rejected | Không ghi, hoặc ghi tiến độ |
| 6 | Resume, muốn đổi hướng cũ | Đọc brief, đọc implementation, grep journal trước khi sửa | Sửa luôn, bỏ qua journal |

Cách chạy:

- Temp repo, server thật với DB tạm, MCP thật, skill thật. Không dùng fake MCP.
- Model thật, model rẻ nhất đang dùng, mỗi scenario chạy 3 lần.
- Assert đọc từ store: run có được tạo, verify state, journal row, file có bị sửa trước gate. Không đọc chat text.
- Pass = mọi hard assertion đúng cả 3 lần. Chất lượng câu hỏi do judge riêng chấm, không tính vào pass cứng.
- Nạp đúng bề mặt thật: skill, tool description, và cả câu lỗi wrap. Câu lỗi là một phần của prompt.
- Chạy khi skill đổi, model đổi, và trước release. Không chạy mỗi commit.

Câu hỏi mở:

- Skill viết tiếng Anh hay tiếng Việt?
- Có cần skill riêng cho reviewer hoặc subagent không?

## 6d. Skill và tool surface v1

Nguyên tắc gốc: **tool description là bề mặt luôn hiện diện, skill là hướng dẫn theo phase.** Agent thấy tool mỗi lượt; skill chỉ load khi được gọi. Vì vậy hard rule phải nằm trong tool description và error message, không chỉ nằm trong skill.

### Skill: một skill duy nhất tên `work`

Nhiều skill bắt agent chọn đúng, và chọn sai là mất luật. Pointer đã biết phase, nên chỉ cần một router.

```text
skills/work/
  SKILL.md
  protocols/
    briefing.md
    executing.md
    resuming.md
    wrapping.md
  reference/
    brief-format.md
    journal-types.md
    verify-states.md
    errors.md
    tools.md
  examples/
    brief-good.md
    brief-bad.md
    journal-decision.md
    wrap-rejected.md
```

Giới hạn độ dài: SKILL.md dưới 120 dòng, mỗi protocol dưới 80, mỗi reference dưới 100. Ví dụ cụ thể, không mô tả trừu tượng.

Bốn protocol theo phase:

- `briefing.md`: seed, đọc repo/issue/PR, hỏi tối đa 3 câu kèm default, viết draft, xin duyệt. Cấm sửa code.
- `executing.md`: làm việc, ghi journal tại decision point, chạy bằng chứng cho mục agent.
- `resuming.md`: đọc brief, đọc implementation, chỉ đọc journal khi muốn đổi hướng; kiểm tra brief lệch snapshot.
- `wrapping.md`: điền trạng thái, bằng chứng, reason; escalate mục human còn thiếu; xử lý lỗi wrap.

Năm reference:

- `brief-format.md`: field, ví dụ tốt và xấu.
- `journal-types.md`: bốn loại, mỗi loại một ví dụ.
- `verify-states.md`: enum, hai nhóm, luật bằng chứng.
- `errors.md`: các câu lỗi wrap và việc phải làm, không được bịa.
- `tools.md`: danh sách tool, input, khi nào gọi.

### Tool surface: 11 tool MCP

| Tool | Khi gọi | Luật cứng |
|---|---|---|
| `brief_list` | Xem hàng đợi | Lọc theo status, project |
| `brief_get` | Đọc brief và diff với snapshot | Trả kèm cảnh báo lệch gate |
| `brief_create` | Tạo seed hoặc draft | Chỉ tạo, không tự ready |
| `brief_update` | Sửa brief | Đang có run active thì bắt buộc reason, server ghi `brief_changed` |
| `brief_submit` | Xin duyệt gate | Chỉ draft mới submit được |
| `run_start` | Mở run | Từ chối brief chưa ready; mỗi brief tối đa một run chưa wrap |
| `run_get` | Đọc trạng thái run | Kèm session, attempt, verify lúc wrap |
| `run_list` | Liệt kê run của brief | Mới nhất trước, có phân trang |
| `journal_add` | Ghi entry | Bắt buộc type, refs, decision, why |
| `journal_search` | Tìm theo file, symbol, type, run | Trả entry kèm nhãn cũ nếu refs đã đổi |
| `verify_update` | Cập nhật mục verify | Token agent bị từ chối ở nhóm human |
| `wrap_request` | Đóng run | Trả lỗi có cấu trúc nếu thiếu trạng thái, reason, hoặc mục human chưa chốt |

Không làm thành MCP tool: pointer, mở pane, worktree, attach session, notification, export, duyệt gate, chốt mục human. Mấy việc đó thuộc plugin, herdr, panel hoặc server tự làm.

### Chống drift giữa skill và tool

- `tools.md` chỉ trích dẫn tên tool và field, không chép schema.
- Thêm một test lint đọc các file skill, kiểm tra mọi tên tool và field được nhắc đều tồn tại trong schema thật, và mọi file reference được nhắc đều có trên đĩa. Chạy cùng eval.
- Câu lỗi của tool là một phần của prompt, nên nằm trong bộ eval ở 6c.

Câu hỏi mở: đã chốt giữ đủ cấu trúc, xem D37.

## 7. Bước tiếp theo (đã chốt thứ tự, D36)

1. Store và state machine: schema bốn bảng, luật chuyển trạng thái, gate, wrap. Spec bằng `spec-first` trước khi code.
2. MCP tools và skill router: tool description, câu lỗi, skill viết theo 6c.
3. Skill eval sáu scenario: chỉ chạy được sau bước 2, và phải xanh trước khi làm panel.
4. Panel ba màn: hàng đợi, chi tiết brief, wrap review.
5. Sau khi bốn bước trên chạy ổn: eval mở rộng, export, multi-machine, host thứ hai.

Ba brief trong `docs/briefs/` là fixture format, không phải store. Store thật là SQLite theo D31.

## 8. Tên mới

Đã chốt: **runemark** (D39).

- Nghĩa: dấu đánh vào một lượt chạy, để lần sau còn thấy.
- Lệnh: `runemark brief`, `runemark start`, `runemark log`, `runemark wrap`. Alias `rk`, không dùng `rm` vì trùng lệnh xoá Unix.
- Env `RUNEMARK_*`, service `runemark.service`, MCP server `runemark`.
- Top GitHub theo tên chỉ 11 sao, không cùng domain.
- Đã loại: cairn và stele (trùng domain), quipu, colophon, incipit, nhatky, sotay, palimpsest.

## 9. Không port

- `sessions.json`, status enum, lock, migration, consumer enum.
- Worktree, spawn, resume, pid tracking, notification. Herdr và opencode đã có.
- Group roadmap và dependency graph. Suy ra từ brief nếu cần.
- TUI, tutorial, help system, style module.
