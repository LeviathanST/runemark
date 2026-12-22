# Kiến trúc hệ thống và user story


Hai câu này phải trả lời trước khi viết bất kỳ dòng code nào. Thiếu phát biểu người dùng và mức enforce ngay từ đầu thì mỗi tính năng cộng thêm tự định hình sản phẩm, và sản phẩm trôi khỏi nhu cầu ban đầu.

## A. Kiến trúc hệ thống

### A1. Contract-driven có nên enforce agent không?

**Vấn đề:** Brief phải đóng vai trò contract giữa human và agent. Nhưng contract ở mức nào là đủ để tránh drift, không biến thành nghi lễ?

Các mức đã xét:

- Chỉ convention: skill hướng dẫn agent, agent vẫn bỏ qua được. Thiếu lưới đỡ bằng máy thì trạng thái trôi theo thời gian.
- Convention cộng gate ở cửa ra vào: server chặn ở lúc mở run, lúc phân quyền và lúc wrap. Trong phiên để convention.
- Canh từng hành động: hook chặn sửa code theo nghĩa của brief. Loại này dễ qua mặt bằng bash và sinh nghi lễ, không chọn.

**Enforce bằng state machine ở server, không canh từng hành động. Xem D28.**

Ý tưởng một câu: server là nơi duy nhất quyết định trạng thái nào hợp lệ. Agent và panel đều gọi server. Việc server không chấp nhận thì không xảy ra, dù agent nói gì trong chat.

Ba cửa enforce:

1. **Cửa vào, lúc mở run.** Brief chỉ mở được run khi đã ready, tức human đã duyệt trên panel. Server từ chối tạo run cho brief draft. Session không mở từ tool thì không gắn kết được với run nào (D24, D25, D26).

2. **Phân quyền theo vai.** Panel của human và token máy của agent là hai quyền khác nhau trên cùng server. Token agent không đặt được trạng thái đạt cho mục nhóm human, không tự duyệt gate được. Server trả lỗi kèm lý do cụ thể để agent sửa tiếp.

3. **Cửa ra, lúc wrap.** Server kiểm tra trước khi cho đóng run:
   - Mọi mục verify phải có trạng thái cuối hợp lệ.
   - Mục `chưa-đạt` và `chưa-kiểm` bắt buộc kèm reason.
   - Mục human bắt buộc do human chốt.
   - Chưa đủ thì wrap bị từ chối kèm lỗi ghi rõ mục chưa điền. Agent thông báo cho user các mục này cần hội ý để quyết định nội dung, không tự điền một mình.
   - Chỉ khi thiếu bằng chứng khách quan từ lệnh chạy thì agent mới tự chạy bổ sung.
   - Quá giới hạn số vòng bị từ chối thì panel hiện run treo chờ human xử lý.

Trong phiên, không enforce cứng:

- Agent tự ghi journal ở decision point theo skill. Tự chạy bằng chứng cho mục nhóm agent.
- Plugin trong pane nhắc một dòng pointer mỗi lượt. Pointer là một dòng ngắn chỉ về trạng thái hiện tại trên server, ví dụ: `Brief X ready, run 2 đang mở, V2 chờ human`. Không nhét toàn bộ brief vào prompt.
- Journal entry mang refs, tức đường dẫn file kèm dòng hoặc symbol mà quyết định nói tới, ví dụ entry J-3 ghi `src/store/runs.ts:42` và lý do snapshot chụp ở gate.
- Khi agent đọc hoặc sửa đúng file đó trong lúc làm, plugin chèn nguyên văn rút gọn của entry vào instruction entry của session:
  - Nội dung: mã J, quyết định, why và phương án bị loại.
  - Opencode đưa khối này vào context ở bước model kế tiếp, agent nhìn thấy trước khi sửa tiếp.
  - Không sửa file, không gửi message mới cho user.
  - Entry gắn theo file; chuyển sang file khác thì thay entry cũ.
  - Đây là kiểu nhắc lúc hành động của Filament, guide mục 5.13: https://raw.githubusercontent.com/invertibleMatrix/filament/main/docs/memory-guide.md
- Không chặn sửa code theo nghĩa của brief. Không có hook canh từng edit.

Hai invariant rẻ mượn từ Filament:

- Journal entry ghi nguồn gốc, human hay agent. Khi mâu thuẫn, lời human thắng, agent không tự ghi đè.
- Refs trong journal được kiểm tra lúc đọc: file còn hay đã đổi, symbol còn hay mất. Cũ thì gắn nhãn đã cũ, không xóa entry.

Không làm:

- Không tự điều phối nhiều agent trên worktree riêng.
- Memory engine chạy embedding và tự học. Nặng, và journal tra bằng refs là đủ ở quy mô một người.
- Thuần convention không có lưới đỡ bằng máy.

Nguồn tham khảo:

- OpenAI, mục "Enforcing architecture and taste" (invariant bằng linter và structural test) và mục "Throughput changes the merge philosophy" (merge gate tối thiểu): https://openai.com/index/harness-engineering/
- Claude Code hooks, mục PreToolUse decision control (chặn tool call trước khi chạy) và mục Stop (chặn kết thúc lượt, đưa lý do quay lại cho agent): https://code.claude.com/docs/en/hooks
- Anthropic, hợp đồng default-FAIL trong `test-results.json` và evaluator tách context ở `claude-code-config/.claude/agents/evaluator.md`: https://github.com/anthropics/cwc-long-running-agents
- Filament, task chỉ land khi check pass (README, mục Several agents on one project): https://github.com/invertibleMatrix/filament
- Filament memory guide, mục 1.4 (learned item, anchor, held back, pitfall) và mục 5.13 (nhắc lúc hành động): https://raw.githubusercontent.com/invertibleMatrix/filament/main/docs/memory-guide.md
- Filament architecture, mục 1 (layer rules) và mục 5 (ratchets test giữ docs khớp code): https://raw.githubusercontent.com/invertibleMatrix/filament/main/docs/ARCHITECTURE.md

### A2. Brief sống ở đâu?

- Project là repo, không phải worktree. Nhiều brief về một project.
- Project có `id` nội bộ, `canonical_remote`, và bảng `aliases`.
- Remote đổi tên hoặc transfer: so root commit hash để nhận ra cùng repo, panel hỏi một lần để gộp alias.
- Repo public không còn là vấn đề, brief không bao giờ đi vào git.
- Export Markdown là bản chụp một chiều, không phải nguồn.

### A3. Run có phải là object persist không?

**Run là record trong store. Xem D30.**

### A4. Journal ở đâu và format nào?

**Lưu trong SQLite của store, bốn bảng `briefs`, `runs`, `journal`, `verify_items`. Xem D31.**

### A5. Integration nào là contract, integration nào chỉ là convenience?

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

## B. Thiên hướng phát triển: user story

**Vấn đề:** Chưa có phát biểu rõ sản phẩm này phục vụ ai, trong tình huống nào, thành công trông như thế nào. Không có phát biểu đó thì mọi feature đều có vẻ hợp lý.

### B1. User story chính

> Khi tôi [vừa mở một session từ tên seed], tôi muốn [agent tự soạn brief và hỏi những thứ còn thiếu], để [tôi không phải mô tả lại từ đầu và vẫn giữ được ý định khi agent sau đọc lại].

Phần người dùng (D27):

- User hiện tại là một mình bạn, một máy. Kiến trúc hướng multi-machine ngay từ đầu: một máy chạy server giữ DB trung tâm, các máy khác là client nối vào qua mạng riêng, mỗi máy một token.
- Server trung tâm phục vụ nhiều repo. Brief gắn với repo bằng dữ liệu trong store, không cài tool vào từng repo.
- Thành công, đề xuất chưa chốt: đo số lần bạn phải mô tả lại việc đã có trong brief, ghi nhận lúc wrap review. Ít dần qua các run là tool có tác dụng.

### B2. System story

Global `AGENTS.md` có một dòng trigger runemark: khi user nhắc runemark hoặc session có Runemark context block, agent load skill `work` trước khi hành động.

Khi một lượt xảy ra trong run đã bind, plugin opencode chèn một Runemark context block vào instructions trước mỗi model call qua context hook. Block gồm:

- Phase: `executing`, `waiting-human`, `wrapping`, `done`.
- Brief slug, briefId, run attempt, runId.
- Các mục verify còn mở hoặc trạng thái final.
- Cảnh báo nếu brief hiện tại lệch snapshot lúc gate.
- Skill và protocol cần đọc, cùng next action.

Không chèn toàn bộ brief; agent đọc brief từ store qua MCP. Context block nằm ở tầng instructions nên không bị compaction cắt; prompt hook chỉ attach session một lần và dọn instruction entry cũ.

Cảnh báo lệch snapshot ghi rõ thay đổi nào, ví dụ `+V3, task edited`, và nhắc: nếu thay đổi vật chất thì hội ý human rồi ghi decision, không tự đi theo brief đã đổi.

Journal không được chèn mặc định. Chỉ chèn entry khi agent chạm file có refs, và đó là tầng sau theo D33.

Ngoài run đã bind, plugin không chèn block; agent briefing dựa vào dòng trigger trong `AGENTS.md` và seed user nhắc runemark. Session-run binding ở MCP chưa được enforce trong code hiện tại.

Phía agent, hard rule nằm trong tool description và câu lỗi; skill đọc theo phase.

### B3. Non-goals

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

## Panel v1

- Hàng đợi: brief theo draft, ready, đang chạy; tiến độ verify nhóm agent và số mục chờ human.
- Chi tiết brief: current state đầy đủ, verify hai nhóm, câu hỏi mở, timeline journal; nút duyệt gate và drop.
- Wrap review theo run: mục `chưa-đạt` và `chưa-kiểm` nổi bật, journal từ đầu run, chốt từng mục human.
- Chỉ đọc và chốt. Không sửa nội dung trong panel. Không tìm kiếm toàn cục ở v1.
