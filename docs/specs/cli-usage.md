---
serve-purpose: Luật CLI in usage khi thiếu tham số bắt buộc và output gọn của `runemark brief list`
status: implemented
decided-by: LeviathanST
decided-on: 2026-12-28
updated-on: 2026-12-28
related-docs:
  - README.md
  - docs/decisions.md
---

# Feature: CLI usage errors và `brief list` gọn

## Mục tiêu

CLI human báo thiếu tham số ngay tại chỗ bằng usage của lệnh, không gửi request rỗng tới server, và `runemark brief list` in slug cùng status có màu trên terminal, lọc theo `--status`. JSON đầy đủ vẫn còn qua `--json` cho script.

## Phạm vi

- Trong: kiểm tra tham số bắt buộc trước khi gọi API cho các lệnh human ở bảng dưới; in usage ra stderr và thoát mã 1 khi thiếu; `runemark brief list` in mỗi brief một dòng slug và status, tô màu status khi xuất ra terminal, lọc bằng `--status`; `runemark brief list --json` trả JSON array đầy đủ như trước; cập nhật README và help nếu cần.
- Ngoài: không đổi output JSON của các lệnh human khác; không đổi thông báo `unknown command`; không đổi route HTTP, MCP tool hay state machine; không thêm validation cho lệnh `open`, `setup`, `doctor`, `serve`, `mcp`.

## Hợp đồng CLI / interface

Thiếu tham số bắt buộc: in ra stderr một dòng nêu tên tham số thiếu, một dòng `Usage: <usage>` của lệnh, một dòng `Run \`runemark help\` to list commands.`, thoát mã 1, không gọi API.

| Lệnh | Tham số bắt buộc | Usage |
| --- | --- | --- |
| `machine revoke` | `<id>` | `runemark machine revoke <id>` |
| `project create` | `--remote` | `runemark project create --remote <remote> [--root <rootCommit>] [--name <name>]` |
| `brief show` | `<briefId>` | `runemark brief show <briefId>` |
| `brief create` | `--project`, `--slug`, `--task`, `--why` | `runemark brief create --project <projectId> --slug <slug> --task <text> --why <text>` |
| `brief approve`, `brief drop`, `brief done`, `brief delete` | `<briefId>` | `runemark brief <sub> <briefId>`, in ra dùng đúng tên sub như `runemark brief approve <briefId>` |
| `verify add` | `<briefId>`, `<code>`, `<group>`, `<text>` | `runemark verify add <briefId> <code> <group> <text>` |
| `verify` | `<itemId>`, `<to>` | `runemark verify <itemId> <to>` |
| `run start` | `<briefId>` | `runemark run start <briefId> [--cwd <dir>] [--branch <name>] [--host <name>]` |
| `run get` | `<runId>` | `runemark run get <runId>` |
| `run list` | `<briefId>` | `runemark run list <briefId>` |
| `wrap` | `<runId>` | `runemark wrap <runId>` |
| `log` | `<runId>` | `runemark log <runId>` |
| `attach` | `--run`, `--session` | `runemark attach --run <runId> --session <sessionId> [--host-ref <ref>]` |
| `pointer` | một trong `--run`, `--brief`, `--project` | `runemark pointer --run <runId> \| --brief <briefId> \| --project <projectId>` |
| `context` | một trong `--run`, `--brief`, `--project` | `runemark context --run <runId> \| --brief <briefId> \| --project <projectId>` |
| `journal add` | `--brief`, `--decision`, `--why` | `runemark journal add --brief <briefId> --decision <text> --why <text> [--type <type>] [--refs <a,b>] [--rejected <text>] [--evidence <text>]` |

`runemark brief list [--status <status>[,<status>...]] [--json]`:

- Không cờ: gọi `/api/state`, in mỗi brief một dòng `<slug><pad><status>`, `pad` là ít nhất 2 dấu cách và đủ để status thẳng cột với slug dài nhất; không header; giữ thứ tự brief server trả về; danh sách rỗng in không gì.
- Màu: chỉ tô cột status khi stdout là TTY hoặc `FORCE_COLOR=1`, và khi `NO_COLOR` không được set. `ready` xanh lá (ANSI 32), `draft` vàng (33), `dropped` đỏ (31), `done` xám mờ (2). Slug không tô màu. Khi pipe, ghi file, `NO_COLOR` set hoặc `--json` thì output không có mã ANSI.
- `--status`: nhận `draft`, `ready`, `dropped`, `done`, nhiều giá trị cách nhau dấu phẩy, ví dụ `--status ready,draft`. Lọc client-side trước khi in và áp cho cả `--json`. Giá trị rỗng hoặc sai in `Usage: runemark brief list [--status <status>[,<status>...]] [--json]` ra stderr, thoát mã 1, không gọi HTTP.
- `--json`: in JSON array đầy đủ brief đúng như output cũ, đã áp bộ lọc nếu có; danh sách rỗng in `[]`.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
| --- | --- | --- |
| `AC-1` | `runemark run start` thiếu `<briefId>` in `Usage: runemark run start <briefId>` ra stderr, thoát mã 1, không gọi HTTP nào | `bun test test/cli/usage.test.ts` |
| `AC-2` | Mọi lệnh trong bảng Hợp đồng CLI thiếu ít nhất một tham số bắt buộc đều in `Usage: ` của lệnh đó ra stderr, thoát mã 1, không gọi HTTP nào | `bun test test/cli/usage.test.ts` |
| `AC-3` | `runemark brief list` in mỗi brief một dòng slug và status, slug pad tối thiểu 2 dấu cách, không in JSON, không header, giữ thứ tự server; danh sách rỗng in rỗng | `bun test test/cli/usage.test.ts` |
| `AC-4` | `runemark brief list --json` không có `--status` in JSON array đầy đủ brief như output trước đây | `bun test test/cli/usage.test.ts` |
| `AC-5` | `brief list` tô màu cột status khi stdout là TTY hoặc `FORCE_COLOR=1`: `ready` mã 32, `draft` mã 33, `dropped` mã 31, `done` mã 2; slug không màu; khi pipe, `NO_COLOR` set hoặc `--json` output không có mã ANSI | `bun test test/cli/usage.test.ts` |
| `AC-6` | `brief list --status ready,draft` chỉ in brief có status trong danh sách; lọc áp cho cả `--json`; `--status` rỗng hoặc sai in `Usage: runemark brief list [--status <status>[,<status>...]] [--json]`, thoát mã 1, không gọi HTTP | `bun test test/cli/usage.test.ts` |

## Câu hỏi mở

- Có cần cờ `--json` cho các lệnh in dữ liệu khác ngoài `brief list` không? Spec này chỉ thêm cho `brief list`.
