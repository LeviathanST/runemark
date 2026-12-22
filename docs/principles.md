---
serve-purpose: Các nguyên tắc chi phối thiết kế và hành vi của runemark
status: implemented
updated-on: 2026-12-22
---

# Nguyên tắc của runemark

Các nguyên tắc dưới đây chi phối thiết kế và hành vi của app. Quyết định cụ thể nằm ở [decisions.md](decisions.md); chi tiết hệ thống nằm ở [architecture.md](architecture.md).

1. **Human quyết định, agent đề xuất.** Agent được soạn proposal, trình bằng chứng và hỏi; agent không tự approve, reject hay chốt thay human. Các quyết định ràng buộc gồm duyệt gate brief, sửa scope sau khi duyệt, chốt mục verify human, bỏ brief hoặc run, và gộp alias project.
2. **Quyết định ràng buộc có hai lựa chọn approve hoặc reject.** Mỗi quyết định là approve hoặc reject trên một proposal cụ thể. Reject phải kèm lý do; im lặng không tính là approve. Các trạng thái kỹ thuật của state machine như `chưa-kiểm` vẫn giữ nguyên, không phải lựa chọn thứ ba của quyết định.
3. **Bằng chứng và nguồn sự thật.** Trạng thái hoàn tất phải có bằng chứng hoặc lý do: `đạt` cần evidence, `chưa-đạt` cần failing output và reason, `chưa-kiểm` cần reason, mục human do human chốt. Store là nguồn sự thật duy nhất; quyết định, snapshot và thay đổi để lại journal có refs kiểm được.
4. **Server giữ luật, model không giữ luật.** Server state machine kiểm token role, trạng thái hợp lệ và trả lỗi có cấu trúc. Host, plugin, context và skill chỉ giúp agent thấy và làm đúng; guard theo từng hành động hay permission allowlist không phải biên bảo đảm.
5. **Không có vòng lặp vô hạn.** Mỗi turn có step cap, tool-call cap, wall-clock timeout, guard chống lặp hoặc không tiến triển và supervisor bên ngoài. Guard phải có test chứng minh agent dừng ở ngưỡng và không gửi request tiếp sau đó.
6. **Host độc lập.** Server, MCP, panel và skill của runemark không khóa vào OpenCode hay DSH. Host adapter giữ mỏng; đổi host phải đi qua cùng bộ eval và giữ tương đương về context, tool, state và quyền.
7. **Context tối thiểu, đúng lúc.** Chỉ inject state ngắn, đúng phase trước mỗi model call; brief và journal đọc qua tool; skill dùng progressive disclosure và protocol theo phase.
