# session-scope-awareness

- **status:** ready
- **task:** Thêm Cross-Session Teammate Awareness: agent quét các session khác trước khi tạo session mới, phát hiện overlap, cập nhật scope khi mở rộng việc.
- **why:** Agent tạo session trùng và không biết việc song song của các session khác như đồng đội. Thiếu quét và ghi chú chéo nên công việc giẫm nhau, dependency bị bỏ sót.
- **context:** Nguồn dựng lại: detail file cũ `~/.ccsm/0af54e00-6c11-46aa-b2de-faa62c41d2df/sessions/session-scope-awareness.md` (completed 2026-06-16). Protocol hiện còn ở `.claude/skills/session-manager/protocols/cross-session-teammate.md`. Trạng thái đạt dưới đây theo END-GATE log thời điểm đó, chưa chạy lại.
- **verify:**
  - **agent:**
    - V1. Agent quét teammate bằng một lệnh rẻ token -- đạt: END-GATE log ghi `ccsm list --active --verbose` khoảng 80 tokens cho toàn bộ session active (2026-06-16)
    - V2. Ghi chú chéo session có format máy đọc được -- đạt: prefix `CROSS-SESSION [source]:` trong `run_note`, `src/main.rs:4213`
    - V3. SKILL.md có protocol 3 patterns (Dependency, Redundancy, Related Work) kèm re-scan triggers và decision flow -- đạt: `.claude/skills/session-manager/protocols/cross-session-teammate.md`
- **out:** Không làm sequence support cho `--cross`. Không làm automated overlap detection bằng NLP/embeddings. Không làm cross-workspace awareness.
- **open:** Không có. Brief lịch sử, dựng lại để thử template.
