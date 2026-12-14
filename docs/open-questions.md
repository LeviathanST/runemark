# Câu hỏi mở

Chỉ giữ câu hỏi chưa quyết. Câu đã quyết nằm trong decisions.md.

## 6. Câu hỏi mở

- **Q1:** Đã chốt. Gate bắt buộc cho mọi run. Xem D13. Hệ quả: cần định nghĩa "run", xem Q6.
- **Q2:** Đã chốt serve qua HTTP server local kèm panel cho human (D20), vòng đời server dùng systemd user service cộng lệnh `serve` dự phòng (D21). Còn mở: export/backup.
  - Đề xuất cũ, đã bị D32 thay thế: brief sống trên bề mặt review của công việc. Giờ brief nằm trong store.
- **Q3:** Queue global hay per-repo?
  - Với local store trung tâm (D19), queue là một query toàn cục qua các brief, không cần file per-repo riêng.
- **Q4:** Ai ghi journal và lúc nào?
  - Đề xuất: agent ghi tại decision point; wrap chốt lại. Plugin chỉ nhắc, không tự viết prose.
- **Q5:** Nhắc queue bằng gì?
  - Đề xuất: plugin inject một pointer tới brief (đường dẫn + trạng thái), không inject toàn bộ brief. Dùng `ctx.session.instructions.entry.put`, giống pattern `nhen.ts`. Không daemon, không cron.
- **Q6:** Đã chốt mức vận hành ở mục 4.3 và D26. Chat không thuộc run nào thì không có nghĩa vụ journal hay verify.
- **Q7:** Journal: ai ghi, độ chi tiết, format. Đã chốt không nằm trong PR body (D18) và nằm trong local store cùng toàn bộ data (D19). Còn mở: granularity của bản ghi đầy đủ cho wrap review.
