# review-pr-12

- **status:** draft
- **task:** Review PR #12 của repo ccsm. Mục đích cụ thể chưa chốt.
- **why:** Chưa rõ, chờ chốt ở briefing. Mặc định đề xuất: rút ra findings có thể hành động được.
- **context:** Seed là tên session `review-pr-12`. PR #12: `fix: lifecycle enforcement`, branch `fix/lifecycle-enforcement`, trạng thái MERGED (kiểm bằng `gh pr view 12` lúc chạy thử briefing).
- **verify:**
  - **agent:**
    - V1. Run review không sửa code -- chưa-làm: đối chiếu diff cuối run, không có thay đổi code ngoài brief và journal
  - **human:**
    - V2. Findings được phân loại theo mức độ, kèm khuyến nghị rõ ràng -- chưa-làm: agent đọc diff và CI của PR #12 lúc briefing rồi trình; human chốt mục đích review và phán quyết findings
- **out:** Chưa chốt. Mặc định không sửa code và không merge thay human.
- **open:** PR đã merge: review hồi tố để học pattern lifecycle enforcement, hay đổi sang PR khác? Mục đích là tìm lỗi còn sót hay trích lesson? Output kỳ vọng là findings list hay cả khuyến nghị hành động tiếp theo?
