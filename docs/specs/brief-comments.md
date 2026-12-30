---
serve-purpose: Luật phiên bàn luận kiểu issue trên brief draft và ready, comment phẳng, mention, timeline và cảnh báo khi duyệt
status: implemented
decided-by: LeviathanST
decided-on: 2026-12-30
updated-on: 2026-12-30
related-docs:
  - docs/features/panel.md
  - docs/specs/store-schema.md
  - docs/specs/state-machine.md
  - docs/skills.md
  - docs/decisions.md
---

# Feature: Phiên bàn luận trên brief

## Mục tiêu

Human và agent trao đổi trên brief `draft` hoặc `ready` bằng phiên bàn luận kiểu issue. Mỗi component như field hoặc verify item có thể có nhiều phiên cùng lúc cho nhiều vấn đề khác nhau. Comment phẳng trong phiên, có mention comment hoặc phiên khác, và timeline ghi mọi thao tác vòng đời. Panel chỉ hiện điểm vào `Tạo bàn luận` tại component, trao đổi diễn ra trong modal phiên; tab `Nhận xét` là inbox theo dõi các phiên.

## Phạm vi

- Trong: bốn bảng `comment_sessions`, `brief_comments`, `comment_mentions`, `comment_session_events` ở migration v8; tạo phiên với tiêu đề và comment đầu; thêm comment phẳng vào phiên đang mở; mention comment cùng phiên hoặc phiên khác cùng brief; đóng/mở lại phiên có ghi event; `quoteStale` tính lúc đọc; 3 MCP tool `brief_comment_list`, `brief_comment_create`, `brief_comment_add` (tool surface 14); panel nút `Tạo bàn luận`/`Bàn luận (N)`, modal phiên dùng style `.reader-modal`, timeline comment và event, tab `Nhận xét` inbox, badge `N phiên mở` trên card hàng đợi, confirm cảnh báo khi duyệt còn phiên mở.
- Ngoài: không sửa hay xóa comment; không reaction, notification hay realtime; không reply lồng (comment phẳng, trả lời bằng mention); không comment trên màn run hay journal; không range highlight theo ký tự; không đổi luật approve ở server; không ghi journal cho phiên bàn luận; brief `dropped` hoặc `done` chỉ đọc phiên; không thêm CSS mới ngoài design hiện có.

## Mô hình dữ liệu

Chi tiết bảng ở [store-schema.md](store-schema.md), migration v8.

- `comment_sessions`: `id`, `brief_id`, `field` hoặc `verify_item_id` (đúng một trong hai), `title`, `status` (`open`/`closed`), `created_at`, `updated_at`. Một component có nhiều phiên; không unique theo target.
- `brief_comments`: `id`, `session_id`, `quote`, `body`, `origin`, `created_at`. Comment phẳng, không `parent_id`, không `resolved_at`.
- `comment_mentions`: `id`, `comment_id`, `target_comment_id` hoặc `target_session_id` (đúng một trong hai), xóa theo comment được nhắc hoặc phiên được nhắc.
- `comment_session_events`: `id`, `session_id`, `type` (`created`/`closed`/`reopened`), `origin`, `detail`, `created_at`.
- `quoteStale` tính lúc đọc cho từng comment: true khi `quote` khác rỗng và không còn là chuỗi con của nội dung đích hiện tại của phiên (`briefs.field` tương ứng hoặc `verify_items.text`).
- Purge brief xóa phiên, comment, mention và event theo cascade. Không migration dữ liệu cũ của bản nháp trước; migration v8 tạo bảng mới.
- Không sinh journal row cho thao tác bàn luận; không thêm journal type.

## Luồng chính

### UC-1: Human mở phiên bàn luận từ component và thao tác trong phiên

1. Trên brief `draft` hoặc `ready`, mỗi field `task`, `why`, `context`, `out`, `open` trong modal thông tin brief và mỗi card verify item có nút `Tạo bàn luận`. Nếu component đã có phiên, hiện thêm nút `Bàn luận (N)` để mở danh sách phiên của component. Brief `dropped` hoặc `done` chỉ còn nút `Bàn luận (N)` đọc.
2. Bấm `Tạo bàn luận` mở modal nhập tiêu đề, nội dung đầu, quote tùy chọn và chọn mention phiên khác nếu có. Server kiểm brief không `dropped`/`done`, target hợp lệ thuộc brief, tiêu đề và body khác rỗng, mention hợp lệ, rồi tạo phiên `open`, event `created`, comment đầu `origin=human`.
3. Modal phiên dùng `.reader-modal` gồm tiêu đề, đích, chip `open`/`closed`, nút `Đóng phiên` hoặc `Mở lại`, timeline gồm comment và event theo thời gian, composer ở cuối nếu phiên đang mở.
4. Comment mới là comment phẳng `origin=human`; human có thể bấm `Trả lời` trên một comment để thêm mention comment đó, hoặc chọn phiên khác trong brief để thêm mention phiên.
5. `Đóng phiên` gọi `closeCommentSession`, đổi status sang `closed`, ghi event `closed` origin human, thời gian. Phiên `closed` chỉ đọc, không thêm comment. `Mở lại` gọi `reopenCommentSession`, đổi sang `open`, ghi event `reopened`. Thao tác lặp lại đúng trạng thái hiện tại không ghi event mới.
6. Tab `Nhận xét` ở màn brief là inbox phiên: lọc `Tất cả`, `Đang mở`, `Đã đóng`; card hiện đích, tiêu đề, trạng thái, số bình luận, cập nhật và nút `Mở phiên`. Tab không có form tạo comment.
7. Thao tác tạo phiên, thêm comment, đóng, mở lại trên brief `dropped` hoặc `done` bị từ chối `brief_dropped` hoặc `brief_done`.

### UC-2: Agent đọc và bình luận qua MCP

1. `brief_comment_list { briefId, status? }` trả danh sách phiên kèm `comments`, `events`, `mentions` và `quoteStale`. `status` nhận `unread` (mặc định), `read`, `all`; giá trị khác trả `comment_status_invalid`. Phiên `unread` là phiên `open` và comment cuối cùng có origin `human`; phiên `read` là phần còn lại (comment cuối do agent hoặc phiên đã đóng).
2. `brief_comment_create { briefId, field?|itemId, title, body, quote?, mentions? }` tạo phiên mới `origin=agent` với comment đầu; mention loại `session` trỏ tới phiên khác cùng brief; mention loại `comment` bị từ chối trong comment đầu vì phiên mới chưa có comment.
3. `brief_comment_add { sessionId, body, quote?, mentions? }` thêm comment phẳng `origin=agent` vào phiên đang `open`; phiên `closed` trả `session_closed`. Mention comment chỉ trỏ tới comment cùng phiên; mention session chỉ trỏ tới phiên khác cùng brief.
4. Agent không có tool đóng hay mở lại phiên. Gọi HTTP close/reopen bằng agent token nhận `human_only`.
5. Skill `work` protocol briefing đọc `brief_comment_list` mặc định danh sách phiên unread trước khi sửa draft; tool description và `reference/tools.md`, `reference/errors.md` cập nhật.

### UC-3: Duyệt brief khi còn phiên mở

1. Panel tính số phiên `open` của brief.
2. Khi human bấm `Duyệt brief` và số phiên mở lớn hơn 0, panel hiện confirm cảnh báo nêu số phiên; hủy thì không gọi approve; đồng ý thì gọi `POST /api/briefs/:id/approve` như hiện tại.
3. Server không đổi luật approve: brief `draft` vẫn approve được khi còn phiên mở.

## Hợp đồng API / interface

- Internal: `createCommentSession(db, briefId, input, actor)`, `addCommentSessionComment(db, sessionId, input, actor)`, `closeCommentSession(db, sessionId, actor)`, `reopenCommentSession(db, sessionId, actor)`, `listCommentSessions(db, briefId, status)`.
- HTTP human: `POST /api/briefs/:id/comment-sessions` body `{ field?, itemId?, title, body, quote?, mentions? }`; `POST /api/comment-sessions/:id/comments` body `{ body, quote?, mentions? }`; `POST /api/comment-sessions/:id/close` body `{}`; `POST /api/comment-sessions/:id/reopen` body `{}`. Bốn route chỉ nhận human token.
- HTTP đọc: `GET /api/briefs/:id` thêm `commentSessions`; `GET /api/state` thêm `openSessions` cho mỗi brief.
- MCP agent: `brief_comment_list`, `brief_comment_create`, `brief_comment_add`; tổng 14 tool; không có tool close/reopen.
- Mentions: mảng `{ kind: "comment"|"session", id }`; trùng lặp bị gộp.
- Lỗi: `comment_title_required`, `comment_body_required`, `comment_target_invalid`, `comment_mention_invalid`, `comment_status_invalid`, `session_not_found`, `session_closed`, `brief_dropped`, `brief_done`, `human_only`; mọi lỗi có `code`, `kind=needs_user`, `message`.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
| --- | --- | --- |
| `AC-1` | Migration v8 tạo bốn bảng phiên/comment/mention/event đúng cột và ràng buộc; purge brief xóa phiên, comment, mention và event của brief, không đụng brief khác; schema version là 8 | `bun test test/store/schema.test.ts`, `bun test test/store/migrations.test.ts`, `bun test test/store/comments.test.ts` |
| `AC-2` | Human và agent tạo phiên với tiêu đề và comment đầu trên brief `draft` và `ready`; thêm comment vào phiên `open`; phiên `closed` từ chối comment `session_closed`; close/reopen chỉ human, ghi event `closed`/`reopened` với origin và thời gian, lặp lại đúng trạng thái không ghi thêm event; brief `dropped`/`done` từ chối mọi thao tác với `brief_dropped`/`brief_done`; thiếu tiêu đề/body trả `comment_title_required`/`comment_body_required`; agent gọi HTTP close/reopen nhận `human_only` | `bun test test/state/brief-comments.test.ts` và `bun test test/server/api.test.ts` |
| `AC-3` | Target phiên sai bị từ chối `comment_target_invalid` (field ngoài enum, itemId không thuộc brief, thiếu hoặc có cả hai target); mention comment chỉ hợp lệ trong cùng phiên, mention session chỉ hợp lệ với phiên khác cùng brief, sai trả `comment_mention_invalid`; mention trùng bị gộp; `quoteStale` true khi quote không còn trong nội dung đích, false khi còn hoặc quote rỗng | `bun test test/state/brief-comments.test.ts` |
| `AC-4` | MCP có đúng 14 tool gồm `brief_comment_list`, `brief_comment_create`, `brief_comment_add`; agent token gọi được ba tool; `brief_comment_list` trả phiên kèm comments, events, mentions, quoteStale; không có MCP tool close/reopen; skill lint xanh | `bun test test/state/brief-comments.test.ts`, `bun test test/skills/lint.test.ts` |
| `AC-5` | Server vẫn approve brief `draft` khi còn phiên mở; panel hiện confirm cảnh báo khi bấm `Duyệt brief` còn phiên mở, hủy thì không gọi approve | `bun test test/server/api.test.ts` và bước thủ công: tạo phiên mở trên brief draft, bấm `Duyệt brief`, thấy confirm nêu số phiên; bấm hủy, brief vẫn `draft` |
| `AC-6` | Panel có nút `Tạo bàn luận` tại field và verify item, nút `Bàn luận (N)` khi đã có phiên; modal phiên dùng `.reader-modal` hiển thị component đích hiện tại (nhãn field và nội dung field hoặc mã, nhóm, state, nội dung verify item) phía trên timeline comment và event, cho thêm comment, đóng/mở lại, hiện chip mention comment và phiên; bấm chip mention comment cuộn tới comment đó và chớp sáng; tab `Nhận xét` là inbox lọc `Tất cả`/`Đang mở`/`Đã đóng` có nút `Mở phiên`; card hàng đợi hiện badge `N phiên mở`; quote lệch hiện `đoạn đã đổi` | Bước thủ công trên panel và Chromium headless: tạo phiên tại field task và verify item, thấy timeline event `created` rồi comment; thêm comment có mention comment và phiên khác; đóng phiên thấy event `closed`, composer ẩn, mở lại thấy event `reopened`; mở tab `Nhận xét` lọc và mở phiên |
| `AC-7` | `brief_comment_list` mặc định chỉ trả phiên `unread`: phiên `open` và comment cuối do human. Agent comment thì phiên thành `read`; human comment tiếp vào phiên đó thì `unread` lại; phiên `closed` không còn `unread`. `status=read` chỉ trả phần còn lại, `status=all` trả tất cả; `status` sai trả `comment_status_invalid` | `bun test test/state/brief-comments.test.ts` |

## Câu hỏi mở

- Có cần sửa hoặc xóa comment không? V1 không có.
- Có cần thông báo đẩy khi phiên mở/đóng không? V1 không có.
