---
serve-purpose: Luật phiên bàn luận kiểu issue trên brief draft và ready, comment phẳng, mention, timeline và cảnh báo khi duyệt
status: implemented
decided-by: LeviathanST
decided-on: 2026-12-30
updated-on: 2026-12-31
related-docs:
  - docs/features/panel.md
  - docs/specs/store-schema.md
  - docs/specs/state-machine.md
  - docs/skills.md
  - docs/decisions.md
---

# Feature: Phiên bàn luận trên brief

## Mục tiêu

Human và agent trao đổi trên brief `draft` hoặc `ready` bằng phiên bàn luận kiểu issue. Mỗi component như field hoặc verify item có thể có nhiều phiên cùng lúc cho nhiều vấn đề khác nhau. Comment phẳng trong phiên, có mention comment hoặc phiên khác, và timeline ghi mọi thao tác vòng đời. Panel chỉ có một nút chat ở topbar để vào chế độ chọn component, trao đổi diễn ra trong modal hai cột có danh sách phiên; tab `Nhận xét` là inbox theo dõi các phiên. Quote lấy bằng cách bôi đen text trong component, lưu kèm nguồn component và bấm được để mở tab mới tới đoạn được trích.

## Phạm vi

- Trong: bốn bảng `comment_sessions`, `brief_comments`, `comment_mentions`, `comment_session_events` ở migration v8 và cột `brief_comments.quote_source` ở migration v10; tạo phiên với tiêu đề và comment đầu; thêm comment phẳng vào phiên đang mở; mention comment cùng phiên hoặc phiên khác cùng brief; đóng/mở lại phiên có ghi event; `quoteStale` tính lúc đọc; 3 MCP tool `brief_comment_list`, `brief_comment_create`, `brief_comment_add` (tool surface 14); panel một nút chat topbar kèm badge tổng số phiên đang mở, chế độ chọn component, modal hai cột gồm list phiên và form tạo hoặc thread, timeline comment và event, tab `Nhận xét` inbox, badge `N phiên mở` trên card hàng đợi, confirm cảnh báo khi duyệt còn phiên mở, quote lấy từ bôi đen text kèm nguồn component, bấm quote mở tab mới tới đoạn trích và tô nền, cảnh báo khi nội dung đích đã đổi.
- Ngoài: không sửa hay xóa comment; không reaction, notification hay realtime; không reply lồng (comment phẳng, trả lời bằng mention); không comment trên màn run hay journal; không range highlight theo ký tự; không đổi luật approve ở server; không ghi journal cho phiên bàn luận; brief `dropped` hoặc `done` chỉ đọc phiên; không thêm CSS mới ngoài design hiện có; chưa ghi nguồn file, dòng hay phiên khác cho quote.

## Mô hình dữ liệu

Chi tiết bảng ở [store-schema.md](store-schema.md), migration v8.

- `comment_sessions`: `id`, `brief_id`, `field` hoặc `verify_item_id` (đúng một trong hai), `title`, `status` (`open`/`closed`), `created_at`, `updated_at`. Một component có nhiều phiên; không unique theo target.
- `brief_comments`: `id`, `session_id`, `quote`, `quote_source`, `body`, `origin`, `created_at`. Comment phẳng, không `parent_id`, không `resolved_at`. `quote_source` là JSON chuỗi rỗng khi không có quote hoặc là quote cũ; khi có quote mới là `{"kind":"field","field":"<field>"}` hoặc `{"kind":"item","itemId":"<id>","code":"<code>"}` lấy từ component của phiên lúc ghi. Quote cũ không được suy lại nguồn.
- `comment_mentions`: `id`, `comment_id`, `target_comment_id` hoặc `target_session_id` (đúng một trong hai), xóa theo comment được nhắc hoặc phiên được nhắc.
- `comment_session_events`: `id`, `session_id`, `type` (`created`/`closed`/`reopened`), `origin`, `detail`, `created_at`.
- `quoteStale` tính lúc đọc cho từng comment: true khi `quote` khác rỗng và không còn là chuỗi con của nội dung đích hiện tại của phiên (`briefs.field` tương ứng hoặc `verify_items.text`).
- Purge brief xóa phiên, comment, mention và event theo cascade. Không migration dữ liệu cũ của bản nháp trước; migration v8 tạo bảng mới; migration v10 thêm cột `quote_source` mặc định rỗng cho mọi row cũ.
- Không sinh journal row cho thao tác bàn luận; không thêm journal type.

## Luồng chính

### UC-1: Human mở phiên bàn luận từ component và thao tác trong phiên

1. Trên brief `draft` hoặc `ready`, panel có một nút chat duy nhất ở topbar góc phải, chỉ hiện ở màn brief và run, kèm badge tổng số phiên đang mở của brief. Không có nút chat trên từng verify card hay field. Bấm nút chat vào chế độ chọn component: hiện thanh nhắc trong vùng nội dung, mọi field `task`, `why`, `context`, `out`, `open` trong modal thông tin brief và mọi card verify item là đích chọn được và được highlight; đích có phiên đang mở hiện badge `N phiên mở`; bấm một đích mở modal hai cột: cột trái là danh sách phiên đang mở và đã đóng của brief; cột phải mặc định là form `Tạo bàn luận` gắn vào component đó. Esc, click ra ngoài hoặc đóng modal thoát chế độ chọn. Brief `dropped` hoặc `done` chỉ chọn được đích có phiên để mở phiên đọc.
2. Form tạo phiên có tiêu đề, nội dung đầu và chọn mention phiên khác nếu có, không có ô nhập quote. Quote lấy bằng cách bôi đen text trong verify text, trong nội dung field ở modal thông tin brief, trong container component của modal hoặc đã bôi đen trước khi vào chế độ chọn; đoạn bôi đen hiện thành chip quote kèm nút bỏ và nguồn component. Server kiểm brief không `dropped`/`done`, target hợp lệ thuộc brief, tiêu đề và body khác rỗng, mention hợp lệ, rồi tạo phiên `open`, event `created`, comment đầu `origin=human`; nếu quote khác rỗng server lưu thêm `quote_source` theo component của phiên.
3. Modal phiên có danh sách phiên ở cột trái; bấm một phiên đổi cột phải sang thread. Thread có tiêu đề, chip `open`/`closed`, nút menu `...` để `Đóng phiên` hoặc `Mở lại`, container component gọn kèm nút `Xem ↗` mở component trong tab mới, timeline gồm comment và event theo thời gian, composer ở cuối nếu phiên đang mở.
4. Comment mới là comment phẳng `origin=human`; human có thể bấm `Trả lời` trên một comment để thêm mention comment đó, hoặc chọn phiên khác trong brief để thêm mention phiên. Composer cũng lấy quote bằng bôi đen text trong component và không có ô nhập quote.
5. Quote hiện trong comment với nguồn component (`Trường <field>` hoặc mã verify). Bấm quote có nguồn mở tab mới giống `Xem ↗`, cuộn tới component đích, tô nền đoạn được trích nếu tìm thấy. Nếu `quoteStale` hoặc không tìm thấy đoạn trong nội dung đích, panel cuộn tới component, chớp component và hiện cảnh báo nói rõ nội dung đích của component được chỉ định đã thay đổi. Quote cũ không có nguồn hiển thị không có nguồn và không bấm được.
6. `Đóng phiên` gọi `closeCommentSession`, đổi status sang `closed`, ghi event `closed` origin human, thời gian. Phiên `closed` chỉ đọc, không thêm comment. `Mở lại` gọi `reopenCommentSession`, đổi sang `open`, ghi event `reopened`. Thao tác lặp lại đúng trạng thái hiện tại không ghi event mới.
7. Tab `Nhận xét` ở màn brief là inbox phiên: lọc `Tất cả`, `Đang mở`, `Đã đóng`; card hiện đích, tiêu đề, trạng thái, số bình luận, cập nhật và nút `Mở phiên`. Tab không có form tạo comment.
8. Thao tác tạo phiên, thêm comment, đóng, mở lại trên brief `dropped` hoặc `done` bị từ chối `brief_dropped` hoặc `brief_done`.

### UC-2: Agent đọc và bình luận qua MCP

1. `brief_comment_list { briefId, status? }` trả danh sách phiên kèm `comments`, `events`, `mentions`, `quoteSource` và `quoteStale`. `quoteSource` là object `{ kind: "field", field }` hoặc `{ kind: "item", itemId, code }`, null khi quote rỗng hoặc quote cũ. `status` nhận `unread` (mặc định), `read`, `all`; giá trị khác trả `comment_status_invalid`. Phiên `unread` là phiên `open` và comment cuối cùng có origin `human`; phiên `read` là phần còn lại (comment cuối do agent hoặc phiên đã đóng).
2. `brief_comment_create { briefId, field?|itemId, title, body, quote?, mentions? }` tạo phiên mới `origin=agent` với comment đầu; nếu quote khác rỗng, server tự lưu `quoteSource` theo target của phiên; mention loại `session` trỏ tới phiên khác cùng brief; mention loại `comment` bị từ chối trong comment đầu vì phiên mới chưa có comment.
3. `brief_comment_add { sessionId, body, quote?, mentions? }` thêm comment phẳng `origin=agent` vào phiên đang `open`; phiên `closed` trả `session_closed`; nếu quote khác rỗng, server tự lưu `quoteSource` theo target của phiên. Mention comment chỉ trỏ tới comment cùng phiên; mention session chỉ trỏ tới phiên khác cùng brief.
4. Agent không có tool đóng hay mở lại phiên. Gọi HTTP close/reopen bằng agent token nhận `human_only`.
5. Skill `work` protocol briefing đọc `brief_comment_list` mặc định danh sách phiên unread trước khi sửa draft; tool description và `reference/tools.md`, `reference/errors.md` cập nhật.

### UC-3: Duyệt brief khi còn phiên mở

1. Panel tính số phiên `open` của brief.
2. Khi human bấm `Duyệt brief` và số phiên mở lớn hơn 0, panel hiện confirm cảnh báo nêu số phiên; hủy thì không gọi approve; đồng ý thì gọi `POST /api/briefs/:id/approve` như hiện tại.
3. Server không đổi luật approve: brief `draft` vẫn approve được khi còn phiên mở.

## Hợp đồng API / interface

- Internal: `createCommentSession(db, briefId, input, actor)`, `addCommentSessionComment(db, sessionId, input, actor)`, `closeCommentSession(db, sessionId, actor)`, `reopenCommentSession(db, sessionId, actor)`, `listCommentSessions(db, briefId, status)`.
- HTTP human: `POST /api/briefs/:id/comment-sessions` body `{ field?, itemId?, title, body, quote?, mentions? }`; `POST /api/comment-sessions/:id/comments` body `{ body, quote?, mentions? }`; `POST /api/comment-sessions/:id/close` body `{}`; `POST /api/comment-sessions/:id/reopen` body `{}`. Bốn route chỉ nhận human token.
- HTTP đọc: `GET /api/briefs/:id` thêm `commentSessions` (comment có `quoteSource`); `GET /api/state` thêm `openSessions` cho mỗi brief.
- MCP agent: `brief_comment_list`, `brief_comment_create`, `brief_comment_add`; tổng 14 tool; không có tool close/reopen. `quoteSource` trả trong `brief_comment_list`, tự suy từ target phiên khi ghi quote; client không gửi `quoteSource`.
- Mentions: mảng `{ kind: "comment"|"session", id }`; trùng lặp bị gộp.
- Lỗi: `comment_title_required`, `comment_body_required`, `comment_target_invalid`, `comment_mention_invalid`, `comment_status_invalid`, `session_not_found`, `session_closed`, `brief_dropped`, `brief_done`, `human_only`; mọi lỗi có `code`, `kind=needs_user`, `message`.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
| --- | --- | --- |
| `AC-1` | Migration v8 tạo bốn bảng phiên/comment/mention/event đúng cột và ràng buộc; purge brief xóa phiên, comment, mention và event của brief, không đụng brief khác; migration v10 thêm cột `brief_comments.quote_source` mặc định rỗng cho row cũ; schema version là 10 | `bun test test/store/schema.test.ts`, `bun test test/store/migrations.test.ts`, `bun test test/store/comments.test.ts` |
| `AC-2` | Human và agent tạo phiên với tiêu đề và comment đầu trên brief `draft` và `ready`; thêm comment vào phiên `open`; phiên `closed` từ chối comment `session_closed`; close/reopen chỉ human, ghi event `closed`/`reopened` với origin và thời gian, lặp lại đúng trạng thái không ghi thêm event; brief `dropped`/`done` từ chối mọi thao tác với `brief_dropped`/`brief_done`; thiếu tiêu đề/body trả `comment_title_required`/`comment_body_required`; agent gọi HTTP close/reopen nhận `human_only` | `bun test test/state/brief-comments.test.ts` và `bun test test/server/api.test.ts` |
| `AC-3` | Target phiên sai bị từ chối `comment_target_invalid` (field ngoài enum, itemId không thuộc brief, thiếu hoặc có cả hai target); mention comment chỉ hợp lệ trong cùng phiên, mention session chỉ hợp lệ với phiên khác cùng brief, sai trả `comment_mention_invalid`; mention trùng bị gộp; `quoteStale` true khi quote không còn trong nội dung đích, false khi còn hoặc quote rỗng | `bun test test/state/brief-comments.test.ts` |
| `AC-4` | MCP có đúng 14 tool gồm `brief_comment_list`, `brief_comment_create`, `brief_comment_add`; agent token gọi được ba tool; `brief_comment_list` trả phiên kèm comments, events, mentions, quoteStale; không có MCP tool close/reopen; skill lint xanh | `bun test test/state/brief-comments.test.ts`, `bun test test/skills/lint.test.ts` |
| `AC-5` | Server vẫn approve brief `draft` khi còn phiên mở; panel hiện confirm cảnh báo khi bấm `Duyệt brief` còn phiên mở, hủy thì không gọi approve | `bun test test/server/api.test.ts` và bước thủ công: tạo phiên mở trên brief draft, bấm `Duyệt brief`, thấy confirm nêu số phiên; bấm hủy, brief vẫn `draft` |
| `AC-6` | Panel không có nút chat trên từng component; chỉ có một nút chat ở topbar góc phải ở màn brief/run kèm badge tổng số phiên đang mở của brief; bấm nút vào chế độ chọn component có thanh nhắc, highlight các đích bàn luận (field trong modal thông tin brief và card verify item) kèm badge `N phiên mở` tại đích có phiên, bấm đích mở modal `.reader-modal` hai cột: cột trái list phiên đang mở và đã đóng, cột phải là form `Tạo bàn luận` hoặc phiên đọc khi brief `dropped`/`done`; Esc, click ngoài hoặc đóng modal thoát chế độ chọn; đổi tab trong modal thông tin brief giữ chế độ chọn; chế độ chọn giữ quote đã bôi đen và dùng được bằng bàn phím (Tab, Enter) và tap trên mobile; modal có tiêu đề, chip trạng thái, menu `...` đóng/mở lại phiên, container component gọn kèm `Xem ↗` mở tab mới, timeline comment phẳng và event, nút `Trả lời`, chip mention comment và phiên, composer gọn; bấm chip mention comment cuộn tới comment và chớp sáng; form tạo và composer không có ô nhập quote, bôi đen text trong verify text, field hoặc container component tạo chip quote kèm nút bỏ; comment có quote hiện nguồn component (`Trường <field>` hoặc mã verify), quote cũ không hiện nguồn và không bấm được; bấm quote có nguồn mở tab mới cuộn tới component đích và tô nền đúng đoạn trích, nếu quote stale hoặc không tìm thấy đoạn thì cuộn tới component, chớp và hiện cảnh báo nói rõ nội dung đích của component được chỉ định đã thay đổi; tab `Nhận xét` là inbox lọc `Tất cả`/`Đang mở`/`Đã đóng` có nút `Mở phiên`; card hàng đợi hiện badge `N phiên mở`; quote lệch hiện `đoạn đã đổi` | Bước thủ công trên panel và Chromium headless 1440x900, 390x844: bôi đen text trong verify item rồi bấm nút chat topbar, chọn V1, thấy chip quote; tạo phiên; bôi đen trong container component khi bình luận, thấy chip quote; gửi comment; comment hiện nguồn quote; bấm quote mở tab tới component và tô nền đoạn trích; sửa nội dung đích rồi bấm quote, thấy cảnh báo nội dung đích đã thay đổi; quote cũ không có nguồn thì không bấm được; Esc và click ngoài thoát chế độ chọn; đổi tab Context/Out/Open trong modal thông tin brief vẫn ở chế độ chọn; Tab tới đích và Enter mở modal; mobile tap đích mở modal; mention comment và phiên; đóng/mở lại phiên qua menu `...`; mở tab `Nhận xét` lọc và mở phiên |
| `AC-7` | `brief_comment_list` mặc định chỉ trả phiên `unread`: phiên `open` và comment cuối do human. Agent comment thì phiên thành `read`; human comment tiếp vào phiên đó thì `unread` lại; phiên `closed` không còn `unread`. `status=read` chỉ trả phần còn lại, `status=all` trả tất cả; `status` sai trả `comment_status_invalid` | `bun test test/state/brief-comments.test.ts` |
| `AC-8` | Comment tạo mới có quote khác rỗng lưu `quote_source` theo component của phiên: `{ kind: "field", field }` hoặc `{ kind: "item", itemId, code }`; comment không quote hoặc quote rỗng có `quote_source` rỗng; row cũ sau migration v10 có `quote_source` rỗng và API/MCP trả `quoteSource` null; comment tạo mới trả `quoteSource` đúng component; cả human lẫn agent tạo comment có quote đều được suy nguồn như nhau | `bun test test/state/brief-comments.test.ts`, `bun test test/store/comments.test.ts`, `bun test test/store/migrations.test.ts` |

## Câu hỏi mở

- Có cần sửa hoặc xóa comment không? V1 không có.
- Có cần thông báo đẩy khi phiên mở/đóng không? V1 không có.
