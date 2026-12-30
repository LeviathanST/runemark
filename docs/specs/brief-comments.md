---
serve-purpose: Luật comment hai chiều trên brief draft và ready, quyền human và agent, cảnh báo khi duyệt còn comment mở
status: implemented
updated-on: 2026-12-30
related-docs:
  - docs/features/panel.md
  - docs/specs/store-schema.md
  - docs/specs/state-machine.md
  - docs/skills.md
  - docs/decisions.md
---

# Feature: Comment trên brief

## Mục tiêu

Human và agent trao đổi ngay trên brief `draft` hoặc `ready` bằng comment gắn theo field hoặc verify item, thay cho chat trôi. Agent đọc comment để sửa brief, trả lời lại; chỉ human đánh dấu comment xong. Panel cảnh báo khi human duyệt gate lúc còn comment mở.

## Phạm vi

- Trong: bảng `brief_comments` ở migration v7; tạo comment gốc, trả lời và resolve; quyền human và agent; quote lệch thì báo `quoteStale`; 3 MCP tool mới `brief_comment_list`, `brief_comment_create`, `brief_comment_reply` (tool surface từ 11 lên 14); nút `Nhận xét` tại field và card verify item; tab `Nhận xét` trên panel làm inbox theo dõi; badge số comment mở trên card hàng đợi; confirm cảnh báo ở nút `Duyệt brief` khi còn comment mở; cập nhật `store-schema.md`, `docs/skills.md`, `docs/features/panel.md` và skill `work`.
- Ngoài: không sửa hay xóa comment; không reaction, mention hay notification; không comment trên màn run hoặc journal; không highlight inline theo range ký tự; không đổi luật `approve` ở server; không ghi journal cho comment; không export hay sync; brief `dropped` hoặc `done` chỉ đọc comment.

## Mô hình dữ liệu

Bảng `brief_comments` thêm ở migration v7, bảng thứ mười của store; chi tiết schema cập nhật ở [store-schema.md](store-schema.md).

| Trường | Kiểu | Ràng buộc |
| --- | --- | --- |
| `id` | TEXT | khóa chính, UUID v4 |
| `brief_id` | TEXT | references `briefs(id)` on delete cascade |
| `parent_id` | TEXT nullable | references `brief_comments(id)` on delete cascade; khác null là reply, chỉ trỏ tới comment gốc |
| `field` | TEXT nullable | một trong `task`, `why`, `context`, `out`, `open`; chỉ comment gốc |
| `verify_item_id` | TEXT nullable | references `verify_items(id)` on delete cascade; chỉ comment gốc |
| `quote` | TEXT | mặc định rỗng; đoạn text được chọn lúc tạo comment, không lưu offset |
| `body` | TEXT | bắt buộc khác rỗng sau khi trim |
| `origin` | TEXT | `human` hoặc `agent` |
| `resolved_at` | TEXT nullable | chỉ comment gốc; null là comment mở |
| `created_at` | TEXT | thời điểm tạo |

- Comment gốc có đúng một trong `field` hoặc `verify_item_id` khác null. Reply có cả hai null và `parent_id` khác null; reply của reply bị từ chối.
- `quoteStale` là giá trị tính lúc đọc, không lưu cột: true khi `quote` khác rỗng và không còn là chuỗi con của nội dung đích hiện tại (`briefs.field` tương ứng hoặc `verify_items.text`).
- Purge brief xóa comment theo cascade. Không migration dữ liệu cũ.
- Comment không sinh journal row; không thêm journal type.

## Luồng chính

### UC-1: Human tạo comment, trả lời và resolve tại component

1. Trên màn brief `draft` hoặc `ready`, mỗi field `task`, `why`, `context`, `out`, `open` trong modal thông tin brief và mỗi card verify item có nút `Nhận xét` kèm số comment. Bấm nút mở thread ngay tại component cùng composer; đích lấy từ component, không chọn đích bằng dropdown.
2. Human nhập body và quote tùy chọn. Server kiểm brief không ở `dropped` hoặc `done`, target hợp lệ và thuộc brief, body khác rỗng, rồi tạo comment gốc `origin=human`.
3. Human trả lời một comment gốc ngay trong thread bằng `POST /api/comments/:id/replies`; reply có `origin=human`.
4. Human bấm `Đánh dấu xong` trong thread gọi `POST /api/comments/:id/resolve`, server đặt `resolved_at`.
5. Tab `Nhận xét` là inbox theo dõi: lọc `Tất cả`, `Đang mở`, `Đã xong`; mỗi card hiện đích, quote, body, state, số reply và nút `Mở tại vị trí` để mở modal đúng field hoặc nhảy về verify item và mở thread tại chỗ. Tab không có form thêm comment.
6. Thao tác tạo, trả lời, resolve trên brief `dropped` hoặc `done` bị từ chối với `brief_dropped` hoặc `brief_done`.

### UC-2: Agent đọc comment, tạo comment và trả lời qua MCP

1. `brief_comment_list { briefId, status? }` trả danh sách comment gốc kèm mảng `replies` và cờ `quoteStale`. `status` nhận `unread` (mặc định), `read`, hoặc `all`; giá trị khác trả `comment_status_invalid`. Thread `unread` là thread chưa resolve và tin nhắn cuối trong thread (comment gốc hoặc reply cuối) có origin `human`; thread `read` là phần còn lại (tin cuối do agent hoặc đã resolve). `all` trả mọi thread.
2. `brief_comment_create { briefId, field?, itemId?, quote?, body }` tạo comment gốc `origin=agent`; cùng luật target và body như human.
3. `brief_comment_reply { commentId, body }` tạo reply `origin=agent` cho một comment gốc đang mở; reply vào comment đã resolve bị từ chối `comment_resolved`.
4. Agent không có tool resolve. Gọi HTTP `POST /api/comments/:id/resolve` bằng agent token bị từ chối `human_only`.
5. Skill `work` protocol briefing thêm bước đọc `brief_comment_list` trước khi sửa draft; tool description và `reference/tools.md`, `reference/errors.md` cập nhật.

### UC-3: Duyệt brief khi còn comment mở

1. Panel tính số comment gốc có `resolved_at` null của brief.
2. Khi human bấm `Duyệt brief` và số đó lớn hơn 0, panel hiện confirm cảnh báo nêu số comment mở; hủy thì không gọi approve; đồng ý thì gọi `POST /api/briefs/:id/approve` như hiện tại.
3. Server không đổi luật approve: brief `draft` vẫn approve được khi còn comment mở. Cảnh báo chỉ ở panel.

## Hợp đồng API / interface

- Internal: `createBriefComment(db, briefId, input, actor)`, `replyBriefComment(db, commentId, body, actor)`, `resolveBriefComment(db, commentId, actor)` (human-only), `listBriefComments(db, briefId)` (kèm `replies`, `quoteStale`).
- HTTP human: `POST /api/briefs/:id/comments` body `{ field?, itemId?, quote?, body }`; `POST /api/comments/:id/replies` body `{ body }`; `POST /api/comments/:id/resolve` body `{}`. Ba route chỉ nhận human token.
- HTTP đọc: `GET /api/briefs/:id` thêm `comments`; `GET /api/state` thêm `openComments` cho mỗi brief.
- MCP agent: thêm `brief_comment_list`, `brief_comment_create`, `brief_comment_reply`; tool list thành 14 tool; người gọi là agent token như các tool hiện có. `brief_comment_list` có `status` enum `unread|read|all`, mặc định `unread`.
- Lỗi: `comment_body_required`, `comment_not_found`, `comment_target_invalid`, `comment_resolved`, `brief_dropped`, `brief_done`, `human_only`; mọi lỗi có `code`, `kind=needs_user`, `message`.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
| --- | --- | --- |
| `AC-1` | Migration v7 tạo bảng `brief_comments` đủ cột và ràng buộc; purge brief xóa comment của brief đó, không đụng brief khác | `bun test test/store/migrations.test.ts`, `bun test test/store/comments.test.ts`, `bun test test/store/purge.test.ts` |
| `AC-2` | Human và agent tạo comment gốc, reply trên brief `draft` và `ready` thành công; brief `dropped` hoặc `done` từ chối tạo, reply, resolve với `brief_dropped` hoặc `brief_done`; body rỗng trả `comment_body_required`; resolve chỉ human, agent gọi HTTP resolve nhận `human_only` | `bun test test/state/brief-comments.test.ts` và `bun test test/server/api.test.ts` |
| `AC-3` | Target sai bị từ chối `comment_target_invalid`: field ngoài enum, itemId không thuộc brief, thiếu hoặc có cả hai target ở comment gốc, reply của reply; reply vào comment đã resolve bị từ chối `comment_resolved`; `quoteStale` true khi quote không còn trong nội dung đích, false khi còn hoặc quote rỗng | `bun test test/state/brief-comments.test.ts` |
| `AC-4` | MCP có đúng 14 tool gồm `brief_comment_list`, `brief_comment_create`, `brief_comment_reply`; agent token gọi được ba tool này; `brief_comment_list` trả comment gốc kèm `replies` và `quoteStale`; không có MCP tool resolve; skill lint xanh | `bun test test/state/brief-comments.test.ts`, `bun test test/skills/lint.test.ts` |
| `AC-7` | `brief_comment_list` mặc định chỉ trả thread `unread`: chưa resolve và tin cuối do human. Agent reply thì thread thành `read`; human reply lại vào thread đó thì `unread` lại; human resolve thì thread không còn `unread`. `status=read` chỉ trả thread read, `status=all` trả tất cả; `status` sai trả `comment_status_invalid` | `bun test test/state/brief-comments.test.ts` |
| `AC-5` | Server vẫn approve brief `draft` khi còn comment mở; panel hiện confirm cảnh báo khi bấm `Duyệt brief` còn comment mở, hủy thì không gọi approve | `bun test test/server/api.test.ts` và bước thủ công: tạo comment mở trên brief draft, bấm `Duyệt brief`, thấy confirm có số comment; bấm hủy, brief vẫn `draft` |
| `AC-6` | Panel có nút `Nhận xét` tại từng field và card verify item để thêm, trả lời, đánh dấu xong tại chỗ; tab `Nhận xét` là inbox có lọc và nút `Mở tại vị trí`; card hàng đợi hiện badge số comment mở; quote lệch hiện `đoạn đã đổi` | Bước thủ công trên panel: bấm `Nhận xét` tại field task, thêm comment có quote, sửa text field làm quote mất, thấy `đoạn đã đổi`; mở tab `Nhận xét` lọc `Đang mở`, bấm `Mở tại vị trí` tới đúng field; thêm reply, resolve, badge giảm |

## Câu hỏi mở

- Có cần mở lại comment đã resolve không? V1 không có, chỉ resolve một chiều.
- Có cần xóa hoặc sửa comment không? V1 không có.
