# Bài học từ thiết kế cũ

Các bài học dưới đây rút từ một thiết kế session registry đã dừng. Bằng chứng gốc nằm ở archive local của tác giả. Mỗi bài ghi đúng ba ý: bài học, chuyện gì xảy ra nếu không có nó, và vì sao.

| Bài học | Nếu không có | Vì sao |
|---|---|---|
| Tách vòng đời brief, run và plan thành các record riêng | Một status enum dùng cho cả draft lẫn run, start không kiểm tra nổi brief đã đủ để chạy chưa | Mỗi vòng đời có luật chuyển trạng thái riêng; gộp chung thì nhãn trạng thái không thuộc về ai |
| Nguồn sự thật duy nhất, không giữ bản sao trạng thái cạnh hệ thống thật | Bản sao trôi ngay khi không ai cập nhật: đo được 163 trên 410 file chi tiết còn nguyên template, 100 mục kẹt ở pending | Agent và người dùng làm việc chính ở nơi khác; nhật ký tự khai không bao giờ được cập nhật đều |
| Gate kiểm nội dung thay vì chỉ kiểm nhãn trạng thái | Session chạy với brief trống nguyên mẫu | Trạng thái là nhãn tự khai; brief đủ hay thiếu là nội dung kiểm được trên server |
| Sửa contract phải để lại dấu vết đối chiếu được | Scope bị sửa im lặng giữa chừng, không còn mốc để biết việc đã lệch khỏi ý định ban đầu | Nếu không có snapshot lúc duyệt và journal quyết định, mọi sửa đổi đều trông hợp lệ sau khi đã xảy ra |
| Không tự làm thứ nền tảng đã có: worktree, spawn, trạng thái sống | Một nửa codebase dành cho consumer đã chết và tính năng nền tảng tự làm, phải bảo trì theo tốc độ nền tảng đổi | Nền tảng tiến lên nuốt các tính năng đó về phía mình; tự làm là nợ bảo trì gấp đôi |
| Journal phải nằm trong tầm đọc của agent khi làm việc | Ghi chú nằm ở kho khó tìm thì không ai ghi, file chi tiết trống template hàng loạt | Agent chỉ đọc thứ nằm trên đường làm việc của nó; kho ngoài tầm tay tương đương không tồn tại |

## Nhu cầu thật

Phần này gồm hai việc:

1. **Queue ý định:** viết một lần, chạy sau, tự nhắc.
2. **Journal:** vì sao chọn hướng này, để agent sau không "sửa" một quyết định có chủ đích.

Nỗi đau chính:

- Lười mô tả lại công việc cho agent mỗi lần resume.
- Agent mới đọc code, thấy lựa chọn kỳ, muốn làm khác, và làm lệch ý định cũ.
