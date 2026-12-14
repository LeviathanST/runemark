# Vì sao runemark: chẩn đoán ccsm cũ và nhu cầu thật

## Chẩn đoán ccsm cũ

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

## Nhu cầu thật

Không thay Nhen. Nhen là capacity trong ngày. Phần này là:

1. **Queue ý định:** viết một lần, chạy sau, tự nhắc.
2. **Journal:** vì sao chọn hướng này, để agent sau không "sửa" một quyết định có chủ đích.

Nỗi đau chính:

- Lười mô tả lại công việc cho agent mỗi lần resume.
- Agent mới đọc code, thấy lựa chọn kỳ, muốn làm khác, và làm lệch ý định cũ.
