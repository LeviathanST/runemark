---
serve-purpose: Luật chọn brief của `runemark open`, cờ `--brief`, và việc agent không mở được run
status: implemented
decided-by: LeviathanST
decided-on: 2026-12-23
updated-on: 2026-12-28
related-docs:
  - docs/decisions.md
  - docs/architecture.md
  - docs/specs/state-machine.md
  - docs/skills.md
---

# Feature: `runemark open` chọn brief và mở run

## Mục tiêu

`runemark open` là đường human mở session làm việc với runemark từ terminal. Lệnh chọn brief, gắn session vào run để plugin OpenCode chèn Runemark context block, và là đường duy nhất để mở run cho agent. Chọn nhầm brief hoặc để agent tự gọi `run_start` làm run chạy mà session không được attach và không có context block.

## Phạm vi

- Trong: cờ `--brief <slug|id>` cho `runemark open`; chọn brief theo trạng thái; dòng brief in trước khi spawn `opencode`; `startRun` chỉ nhận actor human; bỏ tool MCP `run_start` còn 11 tool; cập nhật `README.md`, `RECIPE.md`, `docs/skills.md`, `skills/work/reference/tools.md`.
- Ngoài: không thêm nút mở run trên panel; không đổi thứ tự chọn khi không có `--brief`; không đổi luật một brief tối đa một run chưa wrap (D26); không đổi cách plugin attach session; không thêm lệnh list project; positional seed giữ nguyên.

## Mô hình dữ liệu

Không thêm bảng hay cột. Brief và run dùng schema sẵn có ở [store-schema.md](store-schema.md).

## Luồng chính

### UC-1: `runemark open --brief <slug|id>`

1. Lệnh resolve project từ `cwd` như hiện tại qua remote hoặc root commit.
2. Lệnh tìm brief trong project khớp `id` hoặc `slug`. Không có brief khớp: lệnh thoát mã khác 0, message nêu giá trị `--brief`, không spawn `opencode`.
3. Brief `dropped` hoặc `done`: lệnh thoát mã khác 0, message nêu slug và status, không spawn `opencode`.
4. Brief `draft`: lệnh spawn `opencode` với prompt briefing cho brief đó như nhánh draft hiện tại, không tạo run, không đặt `RUNEMARK_RUN_ID`.
5. Brief `ready` có run chưa wrap: lệnh dùng run đó, đặt `RUNEMARK_RUN_ID`, spawn `opencode` với prompt `Continue the active run.`.
6. Brief `ready` không có run chưa wrap: lệnh tạo run mới qua `POST /api/runs` bằng human token, đặt `RUNEMARK_RUN_ID` của run mới, spawn `opencode` với prompt `Continue the active run.`.
7. Trước khi spawn `opencode`, lệnh in một dòng `runemark: brief <slug> (<briefId>)` ra stdout.

### UC-2: `runemark open` không có `--brief`

1. Thứ tự chọn giữ nguyên: run chưa wrap, rồi brief `ready` mới nhất, rồi brief `draft` mới nhất.
2. Lệnh in dòng `runemark: brief <slug> (<briefId>)` trước khi spawn `opencode`.
3. Không có brief nào thuộc ba loại trên: lệnh thoát mã khác 0 với message hiện tại.
4. `--brief` cùng seed trong một lệnh bị từ chối, lệnh thoát mã khác 0, không spawn `opencode`.

### UC-3: Agent không mở được run

1. `startRun` chỉ nhận actor `human`. Actor `agent` bị từ chối `code=human_only`, `kind=needs_user`, không tạo run và không ghi journal. Message nêu `runemark open --brief <briefId>` là đường mở run.
2. MCP không có tool `run_start`; `POST /api/tools/run_start` trả 404 `unknown tool`. Agent muốn có run thì nhờ human chạy `runemark open --brief <id>`.
3. `runemark run start` bằng human token vẫn tạo run như cũ. `runemark open` tạo run bằng human token.

## Hợp đồng API / interface

- CLI: `runemark open [--brief <slug|id>] [seed]`. `--brief` và seed loại trừ nhau. Lỗi in message và thoát mã khác 0. Dòng `runemark: brief <slug> (<briefId>)` in ra stdout trước khi `opencode` chạy.
- `startRun(briefId, actor, meta?)`: `actor.kind === "human"` bắt buộc; sai trả `StateError` `code=human_only`, `kind=needs_user`, message nêu `runemark open --brief <briefId>`.
- MCP tool list có 11 tool, không có `run_start`. `POST /api/tools/run_start` trả 404 `unknown tool`.
- `POST /api/runs`: giữ route hiện tại; agent token gọi trả `human_only`.

## Acceptance criteria

| ID | Điều kiện | Cách kiểm |
| --- | --- | --- |
| `AC-1` | `runemark open --brief <slug>` với brief `draft` spawn `opencode` bằng prompt briefing của brief đó, không tạo run, không đặt `RUNEMARK_RUN_ID`, stdout có `runemark: brief <slug> (<briefId>)` | `bun test test/cli/open.test.ts` |
| `AC-2` | `runemark open --brief <id>` với brief `ready` chưa có run tạo run `attempt=1` và spawn `opencode` với `RUNEMARK_RUN_ID` của run đó; gọi lại khi run chưa wrap dùng lại run cũ, không tạo attempt 2 | `bun test test/cli/open.test.ts` |
| `AC-3` | `--brief` không khớp brief nào trong project, brief `dropped`, brief `done`, hoặc `--brief` cùng seed: lệnh thoát mã khác 0, message nêu lý do, `opencode` không được spawn | `bun test test/cli/open.test.ts` |
| `AC-4` | Không `--brief`: thứ tự chọn là run chưa wrap, brief `ready` mới nhất, brief `draft` mới nhất; stdout in dòng `runemark: brief <slug> (<briefId>)` trước khi `opencode` chạy | `bun test test/cli/open.test.ts` |
| `AC-5` | `startRun` với actor agent trả `human_only`, `kind=needs_user`, message nêu `runemark open --brief <id>`, không tạo run, không ghi journal; MCP tool list có 11 tool và không có `run_start`; `POST /api/runs` với agent token trả `human_only` | `bun test test/state/run-create.test.ts`, `bun test test/server/api.test.ts` và `bun test test/skills/lint.test.ts` |

## Câu hỏi mở

- Có cần nút `Mở run` trên panel sau này không? Nếu có thì thêm `UC` và `AC` mới ở [panel.md](../features/panel.md).
